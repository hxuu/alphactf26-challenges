package engine

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"sort"
	"sync"
	"time"

	"algeriaguessr/internal/config"
	"algeriaguessr/internal/ledger"
	"algeriaguessr/internal/protocol"

	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	evStart        = "start"
	evPause        = "pause"
	evResume       = "resume"
	evExtend       = "extend"
	evSkip         = "skip"
	evVoidRound    = "void_round"
	evVoidSession  = "void_session"
	evClient       = "client"
	evConnect      = "connect"
	evDisconnect   = "disconnect"
	evSnapshot     = "snapshot"
	evDashboard    = "dashboard"
	evSync         = "sync"
	evTimer        = "timer"
	evTeamsChanged = "teams_changed"
)

type actorEvent struct {
	kind        string
	gen         int64
	timerKind   string
	timerAction string

	reply     chan error
	snapReply chan *protocol.SessionSnapshotData
	dashReply chan *LiveDashboard

	clientKind string
	payload    []byte
	socketID   string
	clientID   string
	teamID     string
	scope      protocol.Scope

	adminID string
	reason  string
	seconds int
	round   int
	viewer  Viewer
}

type seatState struct {
	Status    protocol.SeatStatus
	ClientID  string
	PrevPilot string
	HoldUntil time.Time
}

type roundCrypto struct {
	Key      []byte
	IV       []byte
	Cipher   []byte
	MimeType string
	Width    int
	Height   int
}

type roundResult struct {
	Submitted   bool
	Auto        bool
	Lat         float64
	Lng         float64
	Year        int
	DistanceKm  float64
	YearDelta   int
	LocPts      int
	YearPts     int
	RoundT2     int
	SubmittedAt time.Time
	RequestID   string
}

type requestRecord struct {
	RequestID  string
	AcceptedAt int64
}

type actor struct {
	mgr  *Manager
	aud  Audience
	clk  Clock
	log  *slog.Logger
	pool *pgxpool.Pool

	id          string
	title       string
	budget      int
	state       protocol.SessionState
	round       int
	totalRounds int
	locRadiusKm float64
	rounds      map[int]roundConfig
	images      map[int]imageRow
	teams       map[string]teamRow
	teamOrder   []string
	dq          map[string]bool

	baseCtx    context.Context
	baseCancel context.CancelFunc

	events chan actorEvent
	done   chan struct{}
	once   sync.Once

	seq int64

	phaseGen   int64
	phaseTimer Timer
	earlyGen   int64
	earlyTimer Timer
	earlyArmed bool

	goAt            time.Time
	deadline        time.Time
	countdownEnds   time.Time
	revealEnds      time.Time
	pausedRemaining time.Duration
	pausedFrom      protocol.SessionState
	recovered       bool
	barrierRound    int
	barrierEnds     time.Time

	crypto        map[int]*roundCrypto
	preparedRound int
	imageReady    map[int]map[string]bool

	drafts         map[string]protocol.DraftGuess
	results        map[string]*roundResult
	lastRequest    map[string]requestRecord
	draftsLogAt    map[string]time.Time
	lastPilotRelay map[string]time.Time
	roundReveals   map[int]*protocol.RoundRevealData
	lastReveal     *protocol.RoundRevealData
	lastBoard      []protocol.LeaderboardRow
	settlement     *SettleSnapshot

	seats       map[string]*seatState
	everClaimed map[string]bool
}

// SettleSnapshot caches the last settlement result for snapshot/dashboard use.
type SettleSnapshot struct {
	MaxPossibleT2 int
	Standings     []TeamSettlementView
}

type TeamSettlementView struct {
	Rank          int
	TeamID        string
	Team          string
	SessionScore  float64
	SessionCTFPts int
	TotalCTFPts   int
}

func (m *Manager) newActor(ctx context.Context, sessionID string, recovered bool) (*actor, error) {
	cfg, err := loadSessionConfig(ctx, m.deps.DB, sessionID)
	if err != nil {
		return nil, err
	}
	if recovered {
		if cfg.State != protocol.SessionPaused {
			return nil, fmt.Errorf("session %s is %s, not PAUSED", sessionID, cfg.State)
		}
	} else if cfg.State != protocol.SessionLobby {
		return nil, ErrNotInLobby
	}
	a := &actor{
		mgr: m, aud: m.audienceOrNoop(), clk: m.deps.Clock, log: m.deps.Logger, pool: m.deps.DB,
		id: sessionID, title: cfg.Title, budget: cfg.Budget,
		locRadiusKm: m.deps.LocRadiusKm,
		state:       cfg.State, round: cfg.CurrentRound, totalRounds: len(cfg.Rounds),
		rounds: map[int]roundConfig{}, images: cfg.Images,
		teams: map[string]teamRow{}, dq: map[string]bool{},
		events: make(chan actorEvent, 256), done: make(chan struct{}),
		crypto: map[int]*roundCrypto{}, imageReady: map[int]map[string]bool{},
		drafts: map[string]protocol.DraftGuess{}, results: map[string]*roundResult{},
		lastRequest: map[string]requestRecord{}, draftsLogAt: map[string]time.Time{},
		lastPilotRelay: map[string]time.Time{},
		roundReveals:   map[int]*protocol.RoundRevealData{},
		seats:          map[string]*seatState{},
		everClaimed:    map[string]bool{},
	}
	for _, r := range cfg.Rounds {
		a.rounds[r.Round] = r
	}
	for _, t := range cfg.Teams {
		a.teams[t.ID] = t
		a.teamOrder = append(a.teamOrder, t.ID)
		a.dq[t.ID] = t.Status == "DISQUALIFIED"
		a.seats[t.ID] = &seatState{Status: protocol.SeatVacant}
	}
	sort.Strings(a.teamOrder)
	if recovered {
		a.recovered = true
		a.state = protocol.SessionPaused
	}
	a.baseCtx, a.baseCancel = context.WithCancel(context.Background())
	go a.run()
	return a, nil
}

func (a *actor) run() {
	for {
		select {
		case ev := <-a.events:
			a.handle(ev)
		case <-a.done:
			return
		}
	}
}

func (a *actor) send(ctx context.Context, ev actorEvent) error {
	select {
	case a.events <- ev:
		return nil
	case <-a.done:
		return ErrNotLive
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (a *actor) submit(ev actorEvent) {
	select {
	case a.events <- ev:
	case <-a.done:
	}
}

func (a *actor) stop() {
	a.once.Do(func() {
		close(a.done)
		a.cancelPhase()
		a.cancelEarly()
		if a.baseCancel != nil {
			a.baseCancel()
		}
	})
}

func (a *actor) replyErr(ev actorEvent, err error) {
	if ev.reply != nil {
		ev.reply <- err
	}
}

func (a *actor) handle(ev actorEvent) {
	switch ev.kind {
	case evSync:
		a.replyErr(ev, nil)
	case evStart:
		a.replyErr(ev, a.onStart(a.ctx(), ev.adminID, ev.reason))
	case evPause:
		a.replyErr(ev, a.onPause(a.ctx(), ev.adminID, ev.reason))
	case evResume:
		a.replyErr(ev, a.onResume(a.ctx(), ev.adminID, ev.reason))
	case evExtend:
		a.replyErr(ev, a.onExtend(a.ctx(), ev.adminID, ev.reason, ev.seconds))
	case evSkip:
		a.replyErr(ev, a.onSkip(a.ctx(), ev.adminID, ev.reason))
	case evVoidRound:
		a.replyErr(ev, a.onVoidRound(a.ctx(), ev.adminID, ev.reason, ev.round))
	case evVoidSession:
		a.replyErr(ev, a.onVoidSession(a.ctx(), ev.adminID, ev.reason))
	case evClient:
		a.replyErr(ev, a.onClient(ev))
	case evConnect:
		a.onConnect(ev.clientID, ev.teamID)
		a.replyErr(ev, nil)
	case evDisconnect:
		a.onDisconnect(ev.clientID, ev.teamID)
		a.replyErr(ev, nil)
	case evTeamsChanged:
		a.reloadTeams(a.ctx())
		a.replyErr(ev, nil)
	case evSnapshot:
		snap := a.buildSnapshot(ev.viewer)
		if snap != nil && a.state == protocol.SessionRoundReveal && a.preparedRound > a.round {
			a.sendRoundPrepareTo(ev.viewer.SocketID, ev.viewer, a.preparedRound)
		}
		if ev.snapReply != nil {
			ev.snapReply <- snap
		}
		a.replyErr(ev, nil)
	case evDashboard:
		d := a.buildDashboard(a.ctx())
		if ev.dashReply != nil {
			ev.dashReply <- d
		}
		a.replyErr(ev, nil)
	case evTimer:
		a.onTimer(ev)
	default:
		a.replyErr(ev, fmt.Errorf("unknown engine event %q", ev.kind))
	}
}

func (a *actor) ctx() context.Context {
	if a.baseCtx != nil {
		return a.baseCtx
	}
	return context.Background()
}

func (a *actor) now() time.Time { return a.clk.Now() }

func (a *actor) nowMs() int64 { return a.now().UnixMilli() }

// --- admin transitions ---

func (a *actor) onStart(ctx context.Context, adminID, reason string) error {
	if a.state != protocol.SessionLobby {
		return fmt.Errorf("%w: state is %s", ErrNotInLobby, a.state)
	}
	if len(a.rounds) == 0 {
		return fmt.Errorf("session has no rounds")
	}
	activeRounds := 0
	for _, r := range a.rounds {
		if r.Voided {
			continue
		}
		activeRounds++
		img, ok := a.images[r.Round]
		if !ok || img.Status != "READY" || img.ServedPath == "" {
			return fmt.Errorf("round %d image is not READY", r.Round)
		}
	}
	if activeRounds == 0 {
		return fmt.Errorf("session has no playable rounds")
	}
	if a.budget < 0 || a.budget > config.TeamScoreCap {
		return fmt.Errorf("ctf_budget must be 0..%d", config.TeamScoreCap)
	}

	tag, err := a.pool.Exec(ctx, `UPDATE sessions SET state = 'COUNTDOWN', started_at = COALESCE(started_at, NOW()), current_round = 0
		WHERE id = $1::uuid AND state = 'LOBBY'`, a.id)
	if err != nil {
		if isUniqueViolation(err) {
			return ErrAlreadyLive
		}
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotInLobby
	}
	a.state = protocol.SessionCountdown
	a.round = 0
	a.countdownEnds = a.now().Add(config.SessionCountdownDuration)
	a.recovered = false
	// Lobby sockets connected before Start become their team's pilot.
	a.autoClaimConnected()

	a.aud.Broadcast("session_countdown", protocol.SessionCountdownData{
		SessionID: a.id, Title: a.title, CTFBudget: a.budget,
		TotalRounds: a.totalRounds, CountdownEndsAt: a.countdownEnds.UnixMilli(),
	})
	a.logEvent(a.ctx(), "session_start", "", "", 0, map[string]any{"admin_id": adminID, "reason": reason}, 0)
	a.logEvent(a.ctx(), "session_countdown", "", "", 0, map[string]any{
		"countdown_ends_at": a.countdownEnds.UnixMilli(), "total_rounds": a.totalRounds,
	}, 0)

	first := a.nextActiveRound(0)
	if first == 0 {
		return fmt.Errorf("no playable round")
	}
	if err := a.prepareRound(first); err != nil {
		// Roll the session back so the organizer can fix the pool and retry.
		a.state = protocol.SessionLobby
		a.round = 0
		a.cancelPhase()
		_, _ = a.pool.Exec(ctx, `UPDATE sessions SET state = 'LOBBY', started_at = NULL WHERE id = $1::uuid AND state = 'COUNTDOWN'`, a.id)
		return err
	}
	a.armPhase(config.SessionCountdownDuration, "countdown_end")
	return nil
}

func (a *actor) onPause(ctx context.Context, adminID, reason string) error {
	if a.state != protocol.SessionRoundActive && a.state != protocol.SessionRoundReveal {
		return fmt.Errorf("%w: cannot pause from %s", ErrInvalidState, a.state)
	}
	now := a.now()
	var remaining time.Duration
	if a.state == protocol.SessionRoundActive {
		remaining = a.deadline.Sub(now)
	} else {
		remaining = a.revealEnds.Sub(now)
	}
	if remaining < 0 {
		remaining = 0
	}
	a.pausedFrom = a.state
	a.pausedRemaining = remaining
	a.state = protocol.SessionPaused
	a.cancelPhase()
	a.cancelEarly()
	if _, err := a.pool.Exec(ctx, `UPDATE sessions SET state = 'PAUSED' WHERE id = $1::uuid`, a.id); err != nil {
		return err
	}
	ms := remaining.Milliseconds()
	a.aud.Broadcast("session_paused", protocol.SessionPausedData{
		SessionID: a.id, Paused: true, PausedRemainingMs: &ms,
	})
	a.logEvent(ctx, "session_paused", "", "", a.round, map[string]any{
		"paused": true, "paused_remaining_ms": ms, "admin_id": adminID, "reason": reason,
	}, 0)
	return nil
}

func (a *actor) onResume(ctx context.Context, adminID, reason string) error {
	if a.state != protocol.SessionPaused {
		return fmt.Errorf("%w: cannot resume from %s", ErrInvalidState, a.state)
	}
	if a.recovered {
		return a.resumeRecovered(ctx, adminID, reason)
	}
	if a.pausedRemaining <= 0 {
		if a.pausedFrom == protocol.SessionRoundReveal {
			a.state = protocol.SessionRoundReveal
			a.afterReveal()
		} else {
			a.state = protocol.SessionRoundActive
			a.closeRound(ctx)
		}
		a.logEvent(ctx, "session_paused", "", "", a.round, map[string]any{"paused": false, "admin_id": adminID, "reason": reason}, 0)
		return nil
	}
	now := a.now()
	if a.pausedFrom == protocol.SessionRoundReveal {
		a.state = protocol.SessionRoundReveal
		a.revealEnds = now.Add(a.pausedRemaining)
		if _, err := a.pool.Exec(ctx, `UPDATE sessions SET state = 'ROUND_REVEAL' WHERE id = $1::uuid`, a.id); err != nil {
			return err
		}
		ms := a.revealEnds.UnixMilli()
		a.aud.Broadcast("session_paused", protocol.SessionPausedData{
			SessionID: a.id, Paused: false, DeadlineAt: &ms,
		})
		a.armPhase(a.pausedRemaining, "reveal_end")
	} else {
		a.state = protocol.SessionRoundActive
		a.deadline = now.Add(a.pausedRemaining)
		if _, err := a.pool.Exec(ctx, `UPDATE sessions SET state = 'ROUND_ACTIVE' WHERE id = $1::uuid`, a.id); err != nil {
			return err
		}
		ms := a.deadline.UnixMilli()
		a.aud.Broadcast("session_paused", protocol.SessionPausedData{
			SessionID: a.id, Paused: false, DeadlineAt: &ms,
		})
		a.armPhase(a.pausedRemaining+config.SubmitGrace, "deadline")
		// Pausing cancels the early-close timer; if every connected team had
		// already submitted, resume must re-arm the 2 s buffer.
		a.maybeScheduleEarly()
	}
	a.logEvent(ctx, "session_paused", "", "", a.round, map[string]any{
		"paused": false, "deadline_at": a.deadline.UnixMilli(), "admin_id": adminID, "reason": reason,
	}, 0)
	return nil
}

func (a *actor) resumeRecovered(ctx context.Context, adminID, reason string) error {
	r := a.round
	if r < 1 {
		r = 1
	}
	if r > a.totalRounds {
		r = a.totalRounds
	}
	a.recovered = false
	a.pausedRemaining = 0
	a.state = protocol.SessionCountdown
	a.round = r
	a.countdownEnds = a.now()
	a.results = map[string]*roundResult{}
	a.drafts = map[string]protocol.DraftGuess{}
	a.lastRequest = map[string]requestRecord{}
	a.imageReady[r] = map[string]bool{}
	if _, err := a.pool.Exec(ctx, `UPDATE sessions SET state = 'COUNTDOWN', current_round = $2 WHERE id = $1::uuid`, a.id, r); err != nil {
		return err
	}
	ms := a.now().UnixMilli()
	a.aud.Broadcast("session_paused", protocol.SessionPausedData{
		SessionID: a.id, Paused: false, DeadlineAt: &ms,
	})
	if err := a.prepareRound(r); err != nil {
		return err
	}
	a.logEvent(ctx, "session_resumed", "", "", r, map[string]any{"recovered": true, "admin_id": adminID, "reason": reason}, 0)
	a.startBarrier(r)
	return nil
}

func (a *actor) onExtend(ctx context.Context, adminID, reason string, seconds int) error {
	if a.state != protocol.SessionRoundActive {
		return fmt.Errorf("%w: extend requires ROUND_ACTIVE", ErrInvalidState)
	}
	if seconds <= 0 || seconds > 300 {
		return fmt.Errorf("seconds must be 1..300")
	}
	a.deadline = a.deadline.Add(time.Duration(seconds) * time.Second)
	a.armPhase(a.deadline.Sub(a.now())+config.SubmitGrace, "deadline")
	a.aud.Broadcast("round_extended", protocol.RoundExtendedData{
		SessionID: a.id, Round: a.round, DeadlineAt: a.deadline.UnixMilli(), AddedS: seconds,
	})
	a.logEvent(ctx, "round_extended", "", "", a.round, map[string]any{
		"added_s": seconds, "deadline_at": a.deadline.UnixMilli(), "admin_id": adminID, "reason": reason,
	}, 0)
	return nil
}

func (a *actor) onSkip(ctx context.Context, adminID, reason string) error {
	switch a.state {
	case protocol.SessionRoundActive:
		a.closeRound(ctx)
	case protocol.SessionPaused:
		if a.pausedFrom == protocol.SessionRoundReveal {
			a.state = protocol.SessionRoundReveal
			a.cancelPhase()
			a.afterReveal()
		} else {
			a.state = protocol.SessionRoundActive
			a.closeRound(ctx)
		}
	case protocol.SessionRoundReveal:
		a.cancelPhase()
		a.afterReveal()
	default:
		return fmt.Errorf("%w: skip requires an active round or reveal", ErrInvalidState)
	}
	a.logEvent(ctx, "admin_skip_round", "", "", a.round, map[string]any{"admin_id": adminID, "reason": reason}, 0)
	return nil
}

func (a *actor) onVoidRound(ctx context.Context, adminID, reason string, round int) error {
	if round < 1 || round > a.totalRounds {
		return fmt.Errorf("round must be 1..%d", a.totalRounds)
	}
	if a.state == protocol.SessionComplete {
		if err := a.mgr.deps.Ledger.VoidRoundRetroactive(ctx, a.id, round, adminID, reason); err != nil {
			return err
		}
		a.rounds[round] = withVoided(a.rounds[round], true, reason)
		a.aud.Broadcast("round_voided", protocol.RoundVoidedData{SessionID: a.id, Round: round, Reason: reason})
		a.logEvent(ctx, "round_voided_retroactive", "", "", round, map[string]any{
			"admin_id": adminID, "reason": reason,
		}, 0)
		return a.rebroadcastCompletion(ctx)
	}
	if a.state == protocol.SessionVoided || a.state == protocol.SessionDraft {
		return fmt.Errorf("%w: cannot void a round of a %s session", ErrInvalidState, a.state)
	}
	rc, ok := a.rounds[round]
	if !ok {
		return fmt.Errorf("round %d not configured", round)
	}
	if rc.Voided {
		return nil
	}
	if _, err := a.pool.Exec(ctx, `UPDATE session_rounds SET voided = TRUE, void_reason = $3
		WHERE session_id = $1::uuid AND round_num = $2`, a.id, round, reason); err != nil {
		return err
	}
	a.rounds[round] = withVoided(rc, true, reason)
	a.aud.Broadcast("round_voided", protocol.RoundVoidedData{SessionID: a.id, Round: round, Reason: reason})
	a.logEvent(ctx, "round_voided", "", "", round, map[string]any{"admin_id": adminID, "reason": reason}, 0)

	switch a.state {
	case protocol.SessionRoundReveal:
		if round == a.round {
			a.cancelPhase()
			a.cancelEarly()
			a.afterReveal()
		}
		return nil
	case protocol.SessionPaused:
		if a.pausedFrom == protocol.SessionRoundReveal {
			// The reveal is frozen; afterReveal will skip the voided round on resume.
			return nil
		}
		if round == a.round || round == a.preparedRound {
			a.cancelPhase()
			a.cancelEarly()
			a.advanceAfterVoid(ctx, round)
		}
		return nil
	case protocol.SessionRoundActive, protocol.SessionCountdown:
		if round == a.round || round == a.preparedRound {
			a.cancelPhase()
			a.cancelEarly()
			a.advanceAfterVoid(ctx, round)
		}
		return nil
	default:
		return nil
	}
}

func (a *actor) advanceAfterVoid(ctx context.Context, voidedRound int) {
	next := a.nextActiveRound(voidedRound)
	if next == 0 {
		a.state = protocol.SessionRoundActive
		a.closeRoundWithoutResults(ctx)
		return
	}
	a.state = protocol.SessionCountdown
	a.round = next
	a.countdownEnds = a.now()
	a.results = map[string]*roundResult{}
	a.drafts = map[string]protocol.DraftGuess{}
	a.lastRequest = map[string]requestRecord{}
	a.imageReady[next] = map[string]bool{}
	_, _ = a.pool.Exec(ctx, `UPDATE sessions SET state = 'COUNTDOWN', current_round = $2 WHERE id = $1::uuid`, a.id, next)
	if err := a.prepareRound(next); err != nil {
		a.log.Error("prepare round after void", "err", err, "session", a.id, "round", next)
		return
	}
	a.startBarrier(next)
}

func (a *actor) onVoidSession(ctx context.Context, adminID, reason string) error {
	if a.state == protocol.SessionVoided {
		return ledger.ErrAlreadyVoided
	}
	if err := a.mgr.deps.Ledger.VoidSession(ctx, a.id, adminID, reason); err != nil {
		return err
	}
	a.state = protocol.SessionVoided
	a.cancelPhase()
	a.cancelEarly()
	a.mgr.setLive("")
	a.mgr.dropRoundCiphers(a.id)
	a.aud.Broadcast("session_voided", protocol.SessionVoidedData{SessionID: a.id, Reason: reason})
	a.logEvent(ctx, "session_voided", "", "", a.round, map[string]any{"admin_id": adminID, "reason": reason}, 0)
	return nil
}

// --- timers ---

func (a *actor) armPhase(d time.Duration, action string) {
	if d < 0 {
		d = 0
	}
	a.phaseGen++
	gen := a.phaseGen
	if a.phaseTimer != nil {
		a.phaseTimer.Stop()
	}
	a.phaseTimer = a.clk.AfterFunc(d, func() {
		a.submit(actorEvent{kind: evTimer, timerKind: "phase", timerAction: action, gen: gen})
	})
}

func (a *actor) cancelPhase() {
	a.phaseGen++
	if a.phaseTimer != nil {
		a.phaseTimer.Stop()
		a.phaseTimer = nil
	}
}

func (a *actor) armEarly(action string, d time.Duration) {
	a.earlyGen++
	gen := a.earlyGen
	if a.earlyTimer != nil {
		a.earlyTimer.Stop()
	}
	a.earlyArmed = true
	a.earlyTimer = a.clk.AfterFunc(d, func() {
		a.submit(actorEvent{kind: evTimer, timerKind: "early", timerAction: action, gen: gen})
	})
}

func (a *actor) cancelEarly() {
	a.earlyGen++
	a.earlyArmed = false
	if a.earlyTimer != nil {
		a.earlyTimer.Stop()
		a.earlyTimer = nil
	}
}

func (a *actor) onTimer(ev actorEvent) {
	switch ev.timerKind {
	case "phase":
		if ev.gen != a.phaseGen {
			return
		}
		switch ev.timerAction {
		case "countdown_end":
			a.afterCountdown()
		case "barrier":
			if a.barrierRound > 0 {
				a.goRound(a.ctx(), a.barrierRound)
			}
		case "deadline":
			if a.state == protocol.SessionRoundActive {
				a.closeRound(a.ctx())
			}
		case "reveal_end":
			a.afterReveal()
		}
	case "early":
		if ev.gen != a.earlyGen || !a.earlyArmed {
			return
		}
		a.earlyArmed = false
		if a.state != protocol.SessionRoundActive {
			return
		}
		if a.allConnectedSubmitted() {
			a.closeRound(a.ctx())
		}
	}
}

func (a *actor) afterCountdown() {
	if a.state != protocol.SessionCountdown {
		return
	}
	r := a.preparedRound
	if r == 0 {
		r = a.nextActiveRound(0)
	}
	if r == 0 {
		return
	}
	a.startBarrier(r)
}

func (a *actor) afterReveal() {
	if a.state != protocol.SessionRoundReveal {
		return
	}
	next := a.nextActiveRound(a.round)
	if next == 0 {
		a.completeSession(a.ctx())
		return
	}
	if a.preparedRound != next {
		if err := a.prepareRound(next); err != nil {
			a.log.Error("prepare next round", "err", err, "session", a.id, "round", next)
			a.completeSession(a.ctx())
			return
		}
	}
	a.startBarrier(next)
}

func (a *actor) startBarrier(r int) {
	if a.allPilotsReady(r) {
		a.goRound(a.ctx(), r)
		return
	}
	a.barrierRound = r
	a.barrierEnds = a.now().Add(config.ImageReadyBarrierMax)
	a.armPhase(config.ImageReadyBarrierMax, "barrier")
	if a.state == protocol.SessionCountdown {
		a.countdownEnds = a.barrierEnds
	}
}

// --- shared helpers ---

func (a *actor) nextActiveRound(after int) int {
	for r := after + 1; r <= a.totalRounds; r++ {
		if rc, ok := a.rounds[r]; ok && !rc.Voided {
			return r
		}
	}
	return 0
}

func (a *actor) activeTeamCount() int {
	n := 0
	for _, id := range a.teamOrder {
		if !a.dq[id] {
			n++
		}
	}
	return n
}

func (a *actor) reloadTeams(ctx context.Context) {
	rows, err := a.pool.Query(ctx, `SELECT id, name, status FROM teams ORDER BY id ASC`)
	if err != nil {
		a.log.Warn("reload teams", "err", err)
		return
	}
	defer rows.Close()
	for rows.Next() {
		var t teamRow
		if err := rows.Scan(&t.ID, &t.Name, &t.Status); err != nil {
			return
		}
		a.teams[t.ID] = t
		a.dq[t.ID] = t.Status == "DISQUALIFIED"
	}
}

func (a *actor) logEvent(ctx context.Context, typ, teamID, clientID string, round int, payload map[string]any, clientTS int64) {
	a.seq++
	raw, _ := json.Marshal(payload)
	var roundArg any
	if round > 0 {
		roundArg = round
	}
	var teamArg any
	if teamID != "" {
		teamArg = teamID
	}
	_, err := a.pool.Exec(ctx, `INSERT INTO events (session_id, round_num, team_id, client_id, seq, type, payload, client_ts)
		VALUES ($1::uuid, $2, $3, $4, $5, $6, $7::jsonb, $8)`,
		a.id, roundArg, teamArg, nullable(clientID), a.seq, typ, string(raw), nullableInt64(clientTS))
	if err != nil {
		a.log.Warn("append event", "err", err, "type", typ, "session", a.id)
	}
}

func withVoided(rc roundConfig, voided bool, reason string) roundConfig {
	rc.Voided = voided
	if voided {
		rc.VoidReason = reason
	}
	return rc
}

func nullable(s string) any {
	if s == "" {
		return nil
	}
	return s
}

func nullableInt64(v int64) any {
	if v == 0 {
		return nil
	}
	return v
}

func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}

// rebroadcastCompletion refreshes clients after a retroactive void.
func (a *actor) rebroadcastCompletion(ctx context.Context) error {
	res, err := a.mgr.deps.Ledger.SettleSession(ctx, a.id)
	if err != nil {
		return err
	}
	a.applySettlement(res)
	a.broadcastSessionComplete(ctx)
	if board, err := a.mgr.deps.Ledger.Leaderboard(ctx, ""); err == nil {
		a.lastBoard = board
		a.aud.Broadcast("leaderboard", protocol.LeaderboardData{Rows: board})
	}
	return nil
}
