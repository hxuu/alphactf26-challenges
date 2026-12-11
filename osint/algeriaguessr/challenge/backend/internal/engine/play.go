package engine

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"sort"
	"time"

	"algeriaguessr/internal/anticheat"
	"algeriaguessr/internal/config"
	"algeriaguessr/internal/ledger"
	"algeriaguessr/internal/media"
	"algeriaguessr/internal/protocol"
	"algeriaguessr/internal/rules"
)

// --- round preparation & go ---

func (a *actor) prepareRound(r int) error {
	rc, ok := a.rounds[r]
	if !ok {
		return fmt.Errorf("round %d not configured", r)
	}
	img, ok := a.images[r]
	if !ok {
		return fmt.Errorf("round %d image missing", r)
	}
	if img.ServedPath == "" {
		return fmt.Errorf("round %d has no served image", r)
	}
	data, err := a.mgr.deps.Store.ReadFile(img.ServedPath)
	if err != nil {
		return fmt.Errorf("read served image: %w", err)
	}
	key, err := media.NewRoundKey()
	if err != nil {
		return err
	}
	ciphertext, err := media.SealRound(key, data)
	if err != nil {
		return err
	}
	servedW, servedH := img.Width, img.Height
	if w, h, err := media.DecodeConfig(data); err == nil {
		servedW, servedH = w, h
	}
	a.crypto[r] = &roundCrypto{
		Key: key.Key, IV: key.IV, Cipher: ciphertext,
		MimeType: "image/jpeg", Width: servedW, Height: servedH,
	}
	a.mgr.putRoundCipher(a.id, r, ciphertext, "image/jpeg")
	a.preparedRound = r
	a.imageReady[r] = map[string]bool{}
	for _, s := range a.aud.Sockets() {
		a.sendRoundPrepareTo(s.ID, viewerFromSocket(s), r)
	}
	a.logEvent(a.ctx(), "round_prepare", "", "", r, map[string]any{
		"duration_s": rc.DurationS, "multiplier": rc.Multiplier, "ciphertext_bytes": len(ciphertext),
	}, 0)
	return nil
}

func viewerFromSocket(s SocketRef) Viewer {
	return Viewer{SocketID: s.ID, Scope: s.Scope, TeamID: s.TeamID, ClientID: s.ClientID}
}

func (a *actor) sendRoundPrepareTo(socketID string, v Viewer, r int) {
	rc, ok := a.rounds[r]
	if !ok {
		return
	}
	c := a.crypto[r]
	if c == nil {
		return
	}
	url, expires := a.mgr.deps.Signer.RoundURL(string(v.Scope), v.ClientID, v.TeamID, a.id, r, rc.DurationS)
	a.aud.Send(socketID, "round_prepare", protocol.RoundPrepareData{
		SessionID: a.id, Round: r, TotalRounds: a.totalRounds,
		DurationS: rc.DurationS, Multiplier: rc.Multiplier,
		Image: protocol.EncryptedImageInfo{
			URL: url, IV: b64(c.IV), MimeType: c.MimeType,
			ExpiresAt: expires, Width: c.Width, Height: c.Height,
		},
	})
}

func (a *actor) goRound(ctx context.Context, r int) {
	if a.state != protocol.SessionCountdown && a.state != protocol.SessionRoundReveal {
		return
	}
	c := a.crypto[r]
	rc, ok := a.rounds[r]
	if !ok || c == nil {
		return
	}
	a.cancelPhase()
	a.cancelEarly()
	a.barrierRound = 0
	a.state = protocol.SessionRoundActive
	a.round = r
	a.preparedRound = r
	a.goAt = a.now()
	a.deadline = a.goAt.Add(time.Duration(rc.DurationS) * time.Second)
	a.results = map[string]*roundResult{}
	a.drafts = map[string]protocol.DraftGuess{}
	a.lastRequest = map[string]requestRecord{}
	a.draftsLogAt = map[string]time.Time{}
	a.lastPilotRelay = map[string]time.Time{}

	if _, err := a.pool.Exec(ctx, `UPDATE sessions SET state = 'ROUND_ACTIVE', current_round = $2 WHERE id = $1::uuid`, a.id, r); err != nil {
		a.log.Warn("persist round_go", "err", err, "session", a.id)
	}
	if _, err := a.pool.Exec(ctx, `UPDATE session_rounds SET go_at = NOW() WHERE session_id = $1::uuid AND round_num = $2`, a.id, r); err != nil {
		a.log.Warn("persist go_at", "err", err)
	}
	a.aud.Broadcast("round_go", protocol.RoundGoData{
		SessionID: a.id, Round: r, GoAt: a.goAt.UnixMilli(), DeadlineAt: a.deadline.UnixMilli(),
		DecryptKey: b64(c.Key),
	})
	a.logEvent(ctx, "round_go", "", "", r, map[string]any{
		"go_at": a.goAt.UnixMilli(), "deadline_at": a.deadline.UnixMilli(), "duration_s": rc.DurationS,
	}, 0)
	// Seed the aggregate progress display (0 / active teams) for players and stage.
	a.aud.Broadcast("submission_progress", a.progressData())
	a.armPhase(time.Duration(rc.DurationS)*time.Second+config.SubmitGrace, "deadline")
	a.maybeScheduleEarly()
}

// --- closing & reveal ---

func (a *actor) closeRound(ctx context.Context) {
	if a.state != protocol.SessionRoundActive {
		return
	}
	a.cancelPhase()
	a.cancelEarly()
	r := a.round
	rc, ok := a.rounds[r]
	if !ok {
		return
	}
	truth, ok := a.images[r]
	if !ok {
		return
	}
	now := a.now()

	// Auto-submit cached complete drafts; explicit submits already stored.
	for _, teamID := range a.teamOrder {
		if a.dq[teamID] {
			continue
		}
		res := a.results[teamID]
		if res != nil && res.Submitted {
			continue
		}
		d := a.drafts[teamID]
		if d.Lat != nil && d.Lng != nil && d.Year != nil {
			a.results[teamID] = a.newResult(truth, rc.K, *d.Lat, *d.Lng, *d.Year, true, "auto", now)
		}
	}

	submissionRows := make([]protocol.TeamRoundSubmission, 0, len(a.teamOrder))
	resultByTeam := map[string]*roundResult{}
	for _, teamID := range a.teamOrder {
		if a.dq[teamID] {
			continue
		}
		res := a.results[teamID]
		row := protocol.TeamRoundSubmission{TeamID: teamID, Team: a.teams[teamID].Name}
		if res != nil && res.Submitted {
			row.Submitted = true
			row.AutoSubmitted = res.Auto
			lat, lng, year := res.Lat, res.Lng, res.Year
			row.Lat = &lat
			row.Lng = &lng
			row.Year = &year
			dist := res.DistanceKm
			delta := res.YearDelta
			row.DistanceKm = &dist
			row.YearDelta = &delta
			row.LocPts = res.LocPts
			row.YearPts = res.YearPts
			row.WeightedPts = float64(res.RoundT2) / 2
			resultByTeam[teamID] = res
		}
		submissionRows = append(submissionRows, row)
	}

	// Persist all results in one idempotent transaction.
	if err := a.persistRoundResults(ctx, r, resultByTeam); err != nil {
		a.log.Error("persist round results", "err", err, "session", a.id, "round", r)
	}
	if _, err := a.pool.Exec(ctx, `UPDATE session_rounds SET reveal_at = NOW() WHERE session_id = $1::uuid AND round_num = $2`, a.id, r); err != nil {
		a.log.Warn("persist reveal_at", "err", err)
	}

	a.state = protocol.SessionRoundReveal
	a.revealEnds = now.Add(config.RevealDuration)
	board, err := a.mgr.deps.Ledger.Leaderboard(ctx, a.id)
	if err != nil {
		a.log.Warn("leaderboard", "err", err)
	}
	reveal := &protocol.RoundRevealData{
		SessionID: a.id, Round: r, Multiplier: rc.Multiplier,
		Truth: protocol.TruthInfo{
			Lat: truth.Lat, Lng: truth.Lng, Year: truth.Year, PlaceName: truth.PlaceName,
		},
		Submissions:  submissionRows,
		Leaderboard:  board,
		RevealEndsAt: a.revealEnds.UnixMilli(),
	}
	a.roundReveals[r] = reveal
	a.lastReveal = reveal
	a.lastBoard = board
	a.aud.Broadcast("round_reveal", reveal)
	a.logEvent(ctx, "round_reveal", "", "", r, map[string]any{
		"submitted": len(resultByTeam), "reveal_ends_at": a.revealEnds.UnixMilli(),
	}, 0)

	// Review-only anti-cheat pass, synchronous so tests can assert flags.
	a.evaluateAntiCheat(ctx, r, truth, rc, resultByTeam)

	next := a.nextActiveRound(r)
	if next > 0 {
		if err := a.prepareRound(next); err != nil {
			a.log.Error("prepare next round", "err", err, "round", next)
			a.preparedRound = 0
		}
	} else {
		a.preparedRound = 0
	}
	a.armPhase(config.RevealDuration, "reveal_end")
}

func (a *actor) closeRoundWithoutResults(ctx context.Context) {
	// Used when the last remaining live round was voided: no reveal is needed.
	a.cancelPhase()
	a.cancelEarly()
	a.completeSession(ctx)
}

func (a *actor) persistRoundResults(ctx context.Context, round int, results map[string]*roundResult) error {
	tx, err := a.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	for _, teamID := range a.teamOrder {
		if a.dq[teamID] {
			continue
		}
		res := results[teamID]
		var submitted, auto bool
		var latArg, lngArg, distArg any
		var yearArg, deltaArg any
		var locPts, yearPts, t2 int
		var submittedAt any
		var requestID any
		if res != nil && res.Submitted {
			submitted = true
			auto = res.Auto
			latArg, lngArg = res.Lat, res.Lng
			yearArg = res.Year
			distArg = res.DistanceKm
			deltaArg = res.YearDelta
			locPts, yearPts, t2 = res.LocPts, res.YearPts, res.RoundT2
			if !res.SubmittedAt.IsZero() {
				submittedAt = res.SubmittedAt
			}
			if res.RequestID != "" {
				requestID = res.RequestID
			}
		}
		_, err := tx.Exec(ctx, `
			INSERT INTO round_submissions (
				session_id, round_num, team_id, submitted, auto_submitted, request_id,
				lat, lng, year, distance_km, year_delta, loc_pts, year_pts, round_t2, submitted_at
			) VALUES ($1::uuid,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
			ON CONFLICT (session_id, round_num, team_id) DO UPDATE SET
				submitted = EXCLUDED.submitted, auto_submitted = EXCLUDED.auto_submitted,
				request_id = EXCLUDED.request_id, lat = EXCLUDED.lat, lng = EXCLUDED.lng,
				year = EXCLUDED.year, distance_km = EXCLUDED.distance_km,
				year_delta = EXCLUDED.year_delta, loc_pts = EXCLUDED.loc_pts,
				year_pts = EXCLUDED.year_pts, round_t2 = EXCLUDED.round_t2,
				submitted_at = EXCLUDED.submitted_at`,
			a.id, round, teamID, submitted, auto, requestID,
			latArg, lngArg, yearArg, distArg, deltaArg, locPts, yearPts, t2, submittedAt)
		if err != nil {
			return err
		}
	}
	if _, err := tx.Exec(ctx, `UPDATE sessions SET state = 'ROUND_REVEAL', current_round = $2 WHERE id = $1::uuid`, a.id, round); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (a *actor) evaluateAntiCheat(ctx context.Context, round int, truth imageRow, rc roundConfig, results map[string]*roundResult) {
	if a.mgr.deps.Anticheat == nil {
		return
	}
	subs := make([]anticheat.Submission, 0, len(results))
	for teamID, res := range results {
		subs = append(subs, anticheat.Submission{
			TeamID: teamID, Team: a.teams[teamID].Name,
			Submitted: res.Submitted, AutoSubmitted: res.Auto,
			Lat: res.Lat, Lng: res.Lng, Year: res.Year,
			DistanceKm: res.DistanceKm, SubmittedAt: res.SubmittedAt,
		})
	}
	if err := a.mgr.deps.Anticheat.EvaluateRound(ctx, anticheat.RoundContext{
		SessionID: a.id, Round: round, TruthLat: truth.Lat, TruthLng: truth.Lng,
		TruthYear: truth.Year, GoAt: a.goAt, Subs: subs,
	}); err != nil {
		a.log.Warn("anticheat round", "err", err)
	}
}

// --- completion ---

func (a *actor) completeSession(ctx context.Context) {
	if a.state == protocol.SessionComplete || a.state == protocol.SessionVoided {
		return
	}
	a.cancelPhase()
	a.cancelEarly()
	res, err := a.mgr.deps.Ledger.SettleSession(ctx, a.id)
	if err != nil {
		a.log.Error("settle session", "err", err, "session", a.id)
		return
	}
	a.applySettlement(res)
	a.state = protocol.SessionComplete
	a.preparedRound = 0
	a.mgr.setLive("")
	a.broadcastSessionComplete(ctx)
	if board, err := a.mgr.deps.Ledger.Leaderboard(ctx, ""); err == nil {
		a.lastBoard = board
		a.aud.Broadcast("leaderboard", protocol.LeaderboardData{Rows: board})
	}
	a.logEvent(ctx, "session_complete", "", "", a.round, map[string]any{
		"max_possible_t2": res.MaxPossibleT2, "already_settled": res.AlreadySettled,
	}, 0)
	if a.mgr.deps.Anticheat != nil {
		if err := a.mgr.deps.Anticheat.EvaluateSessionOutliers(ctx, a.id); err != nil {
			a.log.Warn("anticheat outliers", "err", err)
		}
		if err := a.mgr.deps.Anticheat.EvaluateSameNetwork(ctx, a.id); err != nil {
			a.log.Warn("anticheat network", "err", err)
		}
	}
}

func (a *actor) applySettlement(res *ledger.SettleResult) {
	view := &SettleSnapshot{MaxPossibleT2: res.MaxPossibleT2}
	for i, s := range res.Standings {
		view.Standings = append(view.Standings, TeamSettlementView{
			Rank: i + 1, TeamID: s.TeamID, Team: s.Team,
			SessionScore: s.SessionScore, SessionCTFPts: s.SessionCTFPts, TotalCTFPts: s.AfterPts,
		})
	}
	a.settlement = view
}

func (a *actor) broadcastSessionComplete(ctx context.Context) {
	if a.settlement == nil {
		return
	}
	baseRounds := make([]protocol.SessionSummaryRound, 0, a.totalRounds)
	rounds := make([]roundConfig, 0, a.totalRounds)
	for _, rc := range a.rounds {
		rounds = append(rounds, rc)
	}
	sort.Slice(rounds, func(i, j int) bool { return rounds[i].Round < rounds[j].Round })
	for _, rc := range rounds {
		img := a.images[rc.Round]
		subs := []protocol.TeamRoundSubmission{}
		if rev, ok := a.roundReveals[rc.Round]; ok && rev != nil && len(rev.Submissions) > 0 {
			subs = rev.Submissions
		} else {
			subs = a.loadRoundSubmissions(ctx, rc.Round)
		}
		baseRounds = append(baseRounds, protocol.SessionSummaryRound{
			Round: rc.Round, Multiplier: rc.Multiplier, Voided: rc.Voided,
			Truth:       protocol.TruthInfo{Lat: img.Lat, Lng: img.Lng, Year: img.Year, PlaceName: img.PlaceName},
			Submissions: subs,
		})
	}
	standings := make([]protocol.SessionStanding, 0, len(a.settlement.Standings))
	for _, s := range a.settlement.Standings {
		standings = append(standings, protocol.SessionStanding{
			Rank: s.Rank, TeamID: s.TeamID, Team: s.Team,
			SessionScore: s.SessionScore, SessionCTFPts: s.SessionCTFPts, TotalCTFPts: s.TotalCTFPts,
		})
	}
	for _, sock := range a.aud.Sockets() {
		roundsCopy := make([]protocol.SessionSummaryRound, len(baseRounds))
		copy(roundsCopy, baseRounds)
		for i := range roundsCopy {
			img := a.images[roundsCopy[i].Round]
			if img.ThumbPath != "" {
				if public := a.mgr.deps.Store.PublicURL(img.ThumbPath); public != "" {
					roundsCopy[i].SummaryImageURL = public
					continue
				}
			}
			if img.ID == "" {
				continue
			}
			url, _ := a.mgr.deps.Signer.SummaryURL(string(sock.Scope), sock.ClientID, sock.TeamID, a.id, img.ID)
			roundsCopy[i].SummaryImageURL = url
		}
		a.aud.Send(sock.ID, "session_complete", protocol.SessionCompleteData{
			SessionID: a.id, Title: a.title, CTFBudget: a.budget,
			MaxPossibleScore: float64(a.settlement.MaxPossibleT2) / 2,
			Standings:        standings, Rounds: roundsCopy,
		})
	}
}

// --- player commands ---

func (a *actor) onClient(ev actorEvent) error {
	switch ev.clientKind {
	case "claim_pilot":
		return a.onClaimPilot(ev)
	case "hand_off_pilot":
		return a.onHandOff(ev)
	case "image_ready":
		return a.onImageReady(ev)
	case "pilot_update":
		return a.onPilotUpdate(ev)
	case "submit":
		return a.onSubmit(ev)
	default:
		a.sendError(ev.socketID, "unknown_type", "Unknown command type: "+ev.clientKind, "")
		return nil
	}
}

func (a *actor) onClaimPilot(ev actorEvent) error {
	var req protocol.ClaimPilotReq
	if err := json.Unmarshal(ev.payload, &req); err != nil {
		a.sendError(ev.socketID, "invalid_request", "Malformed claim_pilot", "")
		return nil
	}
	if req.SessionID != "" && req.SessionID != a.id {
		a.sendError(ev.socketID, "wrong_session", "Not the live session", "")
		return nil
	}
	if ev.teamID == "" {
		a.sendError(ev.socketID, "not_team", "Only team sockets can pilot", "")
		return nil
	}
	if a.state == protocol.SessionComplete || a.state == protocol.SessionVoided {
		a.sendError(ev.socketID, "session_over", "Session is over", "")
		return nil
	}
	seat := a.seat(ev.teamID)
	now := a.now()
	switch seat.Status {
	case protocol.SeatOccupied:
		if seat.ClientID != ev.clientID {
			a.sendError(ev.socketID, "seat_occupied", "Another teammate is piloting", "")
			return nil
		}
	default:
		if !seat.HoldUntil.IsZero() && now.Before(seat.HoldUntil) && seat.PrevPilot != ev.clientID {
			ms := seat.HoldUntil.Sub(now).Milliseconds()
			a.sendError(ev.socketID, "seat_held", fmt.Sprintf("Pilot seat is held for %d ms", ms), "")
			return nil
		}
		a.occupy(ev.teamID, ev.clientID, "claim")
	}
	a.logEvent(a.ctx(), "claim_pilot", ev.teamID, ev.clientID, a.round, map[string]any{}, 0)
	a.aud.Send(ev.socketID, "seat_state", a.seatStateData(ev.teamID))
	snap := a.buildSnapshot(Viewer{SocketID: ev.socketID, Scope: protocol.ScopeTeam, TeamID: ev.teamID, ClientID: ev.clientID})
	if snap != nil {
		a.aud.Send(ev.socketID, "session_snapshot", snap)
	}
	return nil
}

func (a *actor) onHandOff(ev actorEvent) error {
	if ev.teamID == "" {
		a.sendError(ev.socketID, "not_team", "Only team sockets can hand off", "")
		return nil
	}
	seat := a.seat(ev.teamID)
	if seat.Status != protocol.SeatOccupied || seat.ClientID != ev.clientID {
		a.sendError(ev.socketID, "not_pilot", "Only the pilot can hand off the seat", "")
		return nil
	}
	seat.Status = protocol.SeatVacant
	seat.ClientID = ""
	seat.PrevPilot = ""
	seat.HoldUntil = time.Time{}
	a.aud.SendTeam(ev.teamID, "", "seat_state", a.seatStateData(ev.teamID))
	a.logEvent(a.ctx(), "hand_off_pilot", ev.teamID, ev.clientID, a.round, map[string]any{}, 0)
	return nil
}

func (a *actor) onImageReady(ev actorEvent) error {
	var req protocol.ImageReadyReq
	if err := json.Unmarshal(ev.payload, &req); err != nil {
		a.sendError(ev.socketID, "invalid_request", "Malformed image_ready", "")
		return nil
	}
	if req.Round < 1 || req.Round > a.totalRounds {
		a.sendError(ev.socketID, "wrong_round", "Unknown round", "")
		return nil
	}
	if req.Round != a.preparedRound && req.Round != a.round {
		return nil
	}
	if a.imageReady[req.Round] == nil {
		a.imageReady[req.Round] = map[string]bool{}
	}
	a.imageReady[req.Round][ev.clientID] = true
	if a.barrierRound == req.Round && (a.state == protocol.SessionCountdown || a.state == protocol.SessionRoundReveal) {
		if a.allPilotsReady(req.Round) {
			a.goRound(a.ctx(), req.Round)
		}
	}
	return nil
}

func (a *actor) onPilotUpdate(ev actorEvent) error {
	var req protocol.PilotUpdateReq
	if err := json.Unmarshal(ev.payload, &req); err != nil {
		a.sendError(ev.socketID, "invalid_request", "Malformed pilot_update", "")
		return nil
	}
	if ev.teamID == "" {
		a.sendError(ev.socketID, "not_team", "Only team sockets can send pilot_update", "")
		return nil
	}
	if !a.isPilot(ev.teamID, ev.clientID) {
		a.sendError(ev.socketID, "not_pilot", "Only the pilot can move the pin", "")
		return nil
	}
	if a.state != protocol.SessionRoundActive || req.Round != a.round {
		a.sendError(ev.socketID, "round_closed", "Round is not active", "")
		return nil
	}
	if err := validateGuessPointers(req.Lat, req.Lng, req.Year); err != "" {
		a.sendError(ev.socketID, "invalid_guess", err, "")
		return nil
	}
	if res := a.results[ev.teamID]; res != nil && res.Submitted {
		a.sendError(ev.socketID, "already_submitted", "Your guess is locked for this round", "")
		return nil
	}
	draft := a.drafts[ev.teamID]
	if req.Lat != nil {
		draft.Lat = req.Lat
	}
	if req.Lng != nil {
		draft.Lng = req.Lng
	}
	if req.Year != nil {
		draft.Year = req.Year
	}
	a.drafts[ev.teamID] = draft
	now := a.now()
	// Relay at most PILOT_UPDATE_MAX_HZ to same-team watchers. The draft is
	// always cached for auto-submit; intermediate frames are dropped.
	relayInterval := time.Second / time.Duration(config.PilotUpdateMaxHz)
	if last, ok := a.lastPilotRelay[ev.teamID]; !ok || now.Sub(last) >= relayInterval {
		a.lastPilotRelay[ev.teamID] = now
		a.aud.SendTeam(ev.teamID, ev.clientID, "pilot_state", protocol.PilotStateData{
			SessionID: a.id, Round: a.round, Lat: draft.Lat, Lng: draft.Lng, Year: draft.Year, Submitted: false,
		})
	}
	if last, ok := a.draftsLogAt[ev.teamID]; !ok || now.Sub(last) >= 500*time.Millisecond {
		a.draftsLogAt[ev.teamID] = now
		payload := map[string]any{}
		if draft.Lat != nil {
			payload["lat"] = *draft.Lat
		}
		if draft.Lng != nil {
			payload["lng"] = *draft.Lng
		}
		if draft.Year != nil {
			payload["year"] = *draft.Year
		}
		a.logEvent(a.ctx(), "pilot_update", ev.teamID, ev.clientID, a.round, payload, 0)
	}
	return nil
}

func (a *actor) onSubmit(ev actorEvent) error {
	var req protocol.SubmitReq
	if err := json.Unmarshal(ev.payload, &req); err != nil {
		a.sendError(ev.socketID, "invalid_request", "Malformed submit", "")
		return nil
	}
	if req.SessionID != "" && req.SessionID != a.id {
		a.sendError(ev.socketID, "wrong_session", "Not the live session", req.RequestID)
		return nil
	}
	if ev.teamID == "" {
		a.sendError(ev.socketID, "not_team", "Only team sockets can submit", req.RequestID)
		return nil
	}
	if a.dq[ev.teamID] {
		a.sendError(ev.socketID, "disqualified", "Your team is disqualified", req.RequestID)
		return nil
	}
	if !a.isPilot(ev.teamID, ev.clientID) {
		a.sendError(ev.socketID, "not_pilot", "Only the pilot can submit", req.RequestID)
		return nil
	}
	if a.state != protocol.SessionRoundActive || req.Round != a.round {
		a.sendError(ev.socketID, "round_closed", "Round is not active", req.RequestID)
		return nil
	}
	now := a.now()
	if now.After(a.deadline.Add(config.SubmitGrace)) {
		a.sendError(ev.socketID, "too_late", "The round deadline has passed", req.RequestID)
		return nil
	}
	if err := validateGuess(req.Lat, req.Lng, req.Year); err != "" {
		a.sendError(ev.socketID, "invalid_guess", err, req.RequestID)
		return nil
	}
	if existing := a.results[ev.teamID]; existing != nil && existing.Submitted {
		if rec, ok := a.lastRequest[ev.teamID]; ok && req.RequestID != "" && rec.RequestID == req.RequestID {
			a.sendAck(ev, req.RequestID, rec.AcceptedAt)
			return nil
		}
		a.sendError(ev.socketID, "duplicate", "Your guess is already locked for this round", req.RequestID)
		return nil
	}
	truth := a.images[a.round]
	rc := a.rounds[a.round]
	res := a.newResult(truth, rc.K, req.Lat, req.Lng, req.Year, false, req.RequestID, now)
	a.results[ev.teamID] = res
	a.lastRequest[ev.teamID] = requestRecord{RequestID: req.RequestID, AcceptedAt: now.UnixMilli()}
	a.sendAck(ev, req.RequestID, now.UnixMilli())
	// Watchers of the same team need the final pilot state so their read-only
	// view can show "Submitted" even though only the pilot receives submit_ack.
	lat, lng, year := req.Lat, req.Lng, req.Year
	a.aud.SendTeam(ev.teamID, ev.clientID, "pilot_state", protocol.PilotStateData{
		SessionID: a.id, Round: a.round, Lat: &lat, Lng: &lng, Year: &year, Submitted: true,
	})
	a.aud.Broadcast("submission_progress", a.progressData())
	a.logEvent(a.ctx(), "submit", ev.teamID, ev.clientID, a.round, map[string]any{
		"lat": req.Lat, "lng": req.Lng, "year": req.Year, "request_id": req.RequestID,
		"round_t2": res.RoundT2, "client_ts": req.ClientTs,
	}, req.ClientTs)
	a.maybeScheduleEarly()
	return nil
}

func (a *actor) sendAck(ev actorEvent, requestID string, acceptedAt int64) {
	a.aud.Send(ev.socketID, "submit_ack", protocol.SubmitAckData{
		SessionID: a.id, Round: a.round, RequestID: requestID, AcceptedAt: acceptedAt,
	})
}

func (a *actor) newResult(truth imageRow, k int, lat, lng float64, year int, auto bool, requestID string, at time.Time) *roundResult {
	score := rules.ScoreGuessWithRadius(lat, lng, year, truth.Lat, truth.Lng, truth.Year, k, a.locRadiusKm)
	return &roundResult{
		Submitted: true, Auto: auto, Lat: lat, Lng: lng, Year: year,
		DistanceKm: score.DistanceKm, YearDelta: score.YearDelta,
		LocPts: score.LocPts, YearPts: score.YearPts, RoundT2: score.RoundT2,
		SubmittedAt: at, RequestID: requestID,
	}
}

func (a *actor) progressData() protocol.SubmissionProgressData {
	submitted := 0
	for _, res := range a.results {
		if res.Submitted {
			submitted++
		}
	}
	return protocol.SubmissionProgressData{
		SessionID: a.id, Round: a.round, SubmittedCount: submitted,
		ActiveTeamsCount: a.activeTeamCount(),
	}
}

func (a *actor) maybeScheduleEarly() {
	if a.state != protocol.SessionRoundActive || a.earlyArmed {
		return
	}
	if !a.allConnectedSubmitted() {
		return
	}
	a.armEarly("early_close", config.EarlyCloseBuffer)
}

func (a *actor) allConnectedSubmitted() bool {
	connected := a.aud.ConnectedTeams()
	if len(connected) == 0 {
		return false
	}
	for teamID := range connected {
		if a.dq[teamID] {
			continue
		}
		res := a.results[teamID]
		if res == nil || !res.Submitted || res.Auto {
			return false
		}
	}
	return true
}

// autoClaimConnected gives every team with connected lobby tabs a pilot seat.
func (a *actor) autoClaimConnected() {
	for _, teamID := range a.teamOrder {
		tabs := a.aud.TeamTabs(teamID)
		if len(tabs) == 0 {
			continue
		}
		s := a.seat(teamID)
		if s.Status == protocol.SeatOccupied {
			continue
		}
		a.occupy(teamID, tabs[0], "first_tab")
	}
}

// --- seats ---

func (a *actor) seat(teamID string) *seatState {
	s, ok := a.seats[teamID]
	if !ok {
		s = &seatState{Status: protocol.SeatVacant}
		a.seats[teamID] = s
	}
	return s
}

func (a *actor) isPilot(teamID, clientID string) bool {
	s := a.seat(teamID)
	return s.Status == protocol.SeatOccupied && s.ClientID == clientID
}

func (a *actor) occupy(teamID, clientID, how string) {
	s := a.seat(teamID)
	s.Status = protocol.SeatOccupied
	s.ClientID = clientID
	s.PrevPilot = ""
	s.HoldUntil = time.Time{}
	a.everClaimed[teamID] = true
	a.aud.SendTeam(teamID, "", "seat_state", a.seatStateData(teamID))
	a.logEvent(a.ctx(), "seat_occupied", teamID, clientID, a.round, map[string]any{"how": how}, 0)
}

func (a *actor) seatStateData(teamID string) protocol.SeatStateData {
	s := a.seat(teamID)
	out := protocol.SeatStateData{SessionID: a.id, Seat: s.Status}
	if s.Status == protocol.SeatOccupied {
		cid := s.ClientID
		out.PilotClientID = &cid
	} else if !s.HoldUntil.IsZero() {
		ms := s.HoldUntil.UnixMilli()
		out.HoldUntil = &ms
	}
	return out
}

func (a *actor) onConnect(clientID, teamID string) {
	if teamID == "" || clientID == "" {
		return
	}
	if _, ok := a.teams[teamID]; !ok {
		return
	}
	if a.state == protocol.SessionComplete || a.state == protocol.SessionVoided || a.state == protocol.SessionDraft {
		return
	}
	s := a.seat(teamID)
	now := a.now()
	if s.Status == protocol.SeatOccupied {
		if s.ClientID == clientID {
			return
		}
		return
	}
	if !s.HoldUntil.IsZero() && now.Before(s.HoldUntil) {
		if s.PrevPilot == clientID {
			a.occupy(teamID, clientID, "reclaim")
		}
		return
	}
	// A team that has never had a pilot gets its first connected tab seated,
	// even when all five tabs arrive in one burst after Start. Once a pilot has
	// existed, a vacant seat is a deliberate hand-off/disconnect and watchers
	// must use Take Over (or the original tab reclaims during the hold).
	if !a.everClaimed[teamID] {
		tabs := a.aud.TeamTabs(teamID)
		if len(tabs) > 0 {
			a.occupy(teamID, tabs[0], "first_tab")
		}
	} else if tabs := a.aud.TeamTabs(teamID); len(tabs) == 0 || (len(tabs) == 1 && tabs[0] == clientID) {
		a.occupy(teamID, clientID, "first_tab")
	}
	if a.state == protocol.SessionRoundActive && a.earlyArmed {
		a.cancelEarly()
		a.maybeScheduleEarly()
	}
}

func (a *actor) onDisconnect(clientID, teamID string) {
	if teamID == "" {
		return
	}
	s, ok := a.seats[teamID]
	if !ok || s.Status != protocol.SeatOccupied || s.ClientID != clientID {
		return
	}
	s.Status = protocol.SeatVacant
	s.ClientID = ""
	s.PrevPilot = clientID
	s.HoldUntil = a.now().Add(config.PilotHoldDuration)
	a.aud.SendTeam(teamID, "", "seat_state", a.seatStateData(teamID))
	a.logEvent(a.ctx(), "pilot_disconnect", teamID, clientID, a.round, map[string]any{
		"hold_until": s.HoldUntil.UnixMilli(),
	}, 0)
}

// --- snapshot ---

func (a *actor) buildSnapshot(v Viewer) *protocol.SessionSnapshotData {
	imgRound := a.round
	if a.state == protocol.SessionCountdown {
		imgRound = a.preparedRound
	}
	rc := a.rounds[imgRound]
	role := protocol.RoleWatcher
	switch v.Scope {
	case protocol.ScopeStage:
		role = protocol.RoleStage
	case protocol.ScopeAdmin:
		role = protocol.RoleAdmin
	default:
		if a.isPilot(v.TeamID, v.ClientID) {
			role = protocol.RolePilot
		}
	}
	snap := &protocol.SessionSnapshotData{
		SessionID: a.id, Title: a.title, State: a.state, CTFBudget: a.budget,
		Round: imgRound, TotalRounds: a.totalRounds, Multiplier: rc.Multiplier, Role: role,
		SubmittedCount: a.submittedCount(), ActiveTeamsCount: a.activeTeamCount(),
	}
	if a.state == protocol.SessionCountdown {
		ms := a.countdownEnds.UnixMilli()
		snap.CountdownEndsAt = &ms
	}
	if !a.goAt.IsZero() && a.state != protocol.SessionCountdown {
		ms := a.goAt.UnixMilli()
		snap.GoAt = &ms
	}
	if a.state == protocol.SessionRoundActive {
		ms := a.deadline.UnixMilli()
		snap.DeadlineAt = &ms
	}
	if a.state == protocol.SessionPaused {
		ms := a.pausedRemaining.Milliseconds()
		snap.PausedRemainingMs = &ms
	}
	if a.state == protocol.SessionRoundReveal {
		ms := a.revealEnds.UnixMilli()
		snap.RevealEndsAt = &ms
	}
	if c := a.crypto[imgRound]; c != nil && a.state != protocol.SessionComplete && a.state != protocol.SessionVoided {
		url, expires := a.mgr.deps.Signer.RoundURL(string(v.Scope), v.ClientID, v.TeamID, a.id, imgRound, rc.DurationS)
		snap.Image = &protocol.EncryptedImageInfo{
			URL: url, IV: b64(c.IV), MimeType: c.MimeType, ExpiresAt: expires,
			Width: c.Width, Height: c.Height,
		}
	}
	if (a.state == protocol.SessionRoundActive || a.state == protocol.SessionRoundReveal) && a.crypto[a.round] != nil {
		key := b64(a.crypto[a.round].Key)
		snap.DecryptKey = &key
	}
	if v.Scope == protocol.ScopeTeam {
		if res := a.results[v.TeamID]; res != nil && res.Submitted {
			snap.YouSubmitted = true
		}
		if d, ok := a.drafts[v.TeamID]; ok {
			draft := d
			snap.Draft = &draft
		}
		seat := a.seatStateData(v.TeamID)
		if info, ok := seatInfo(seat); ok {
			snap.Seat = info
		}
	}
	if a.state == protocol.SessionRoundReveal && a.lastReveal != nil {
		snap.Reveal = a.lastReveal
	}
	return snap
}

func seatInfo(s protocol.SeatStateData) (*protocol.SeatInfo, bool) {
	info := &protocol.SeatInfo{Status: s.Seat, PilotClientID: s.PilotClientID, HoldUntil: s.HoldUntil}
	return info, true
}

func (a *actor) submittedCount() int {
	n := 0
	for _, res := range a.results {
		if res.Submitted {
			n++
		}
	}
	return n
}

// --- validation ---

func validateGuess(lat, lng float64, year int) string {
	if math.IsNaN(lat) || math.IsInf(lat, 0) || lat < -90 || lat > 90 {
		return "lat must be a finite value in [-90, 90]"
	}
	if math.IsNaN(lng) || math.IsInf(lng, 0) || lng < -180 || lng > 180 {
		return "lng must be a finite value in [-180, 180]"
	}
	if year < config.YearMin || year > config.YearMax {
		return fmt.Sprintf("year must be an integer in [%d, %d]", config.YearMin, config.YearMax)
	}
	return ""
}

func validateGuessPointers(lat, lng *float64, year *int) string {
	if lat != nil && (math.IsNaN(*lat) || math.IsInf(*lat, 0) || *lat < -90 || *lat > 90) {
		return "lat must be a finite value in [-90, 90]"
	}
	if lng != nil && (math.IsNaN(*lng) || math.IsInf(*lng, 0) || *lng < -180 || *lng > 180) {
		return "lng must be a finite value in [-180, 180]"
	}
	if year != nil && (*year < config.YearMin || *year > config.YearMax) {
		return fmt.Sprintf("year must be an integer in [%d, %d]", config.YearMin, config.YearMax)
	}
	return ""
}

func (a *actor) allPilotsReady(r int) bool {
	for teamID, s := range a.seats {
		if s.Status != protocol.SeatOccupied {
			continue
		}
		if !a.aud.IsClientConnected(s.ClientID) {
			continue
		}
		if a.imageReady[r] == nil || !a.imageReady[r][s.ClientID] {
			return false
		}
		_ = teamID
	}
	return true
}

func (a *actor) sendError(socketID, code, message, requestID string) {
	data := protocol.ErrorData{Code: code, Message: message}
	if requestID != "" {
		data.RequestID = &requestID
	}
	a.aud.Send(socketID, "error", data)
}

// loadRoundSubmissions rebuilds the summary pins from PostgreSQL when the
// in-memory reveal was lost (server restart mid-session).
func (a *actor) loadRoundSubmissions(ctx context.Context, round int) []protocol.TeamRoundSubmission {
	rows, err := a.pool.Query(ctx, `
		SELECT rs.team_id, COALESCE(t.name, rs.team_id), rs.submitted, rs.auto_submitted,
		       rs.lat, rs.lng, rs.year, rs.distance_km, rs.year_delta,
		       rs.loc_pts, rs.year_pts, rs.round_t2
		FROM round_submissions rs
		LEFT JOIN teams t ON t.id = rs.team_id
		WHERE rs.session_id = $1::uuid AND rs.round_num = $2
		ORDER BY rs.team_id ASC`, a.id, round)
	if err != nil {
		return nil
	}
	defer rows.Close()
	var out []protocol.TeamRoundSubmission
	for rows.Next() {
		var row protocol.TeamRoundSubmission
		var auto bool
		var lat, lng, dist *float64
		var year, delta *int
		var t2 int
		if err := rows.Scan(&row.TeamID, &row.Team, &row.Submitted, &auto,
			&lat, &lng, &year, &dist, &delta, &row.LocPts, &row.YearPts, &t2); err != nil {
			return out
		}
		row.AutoSubmitted = auto
		row.Lat, row.Lng, row.Year = lat, lng, year
		row.DistanceKm, row.YearDelta = dist, delta
		row.WeightedPts = float64(t2) / 2
		out = append(out, row)
	}
	return out
}
