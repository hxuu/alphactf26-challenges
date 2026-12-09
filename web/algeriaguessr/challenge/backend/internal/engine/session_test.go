package engine_test

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"testing"
	"time"

	"algeriaguessr/internal/engine"
	"algeriaguessr/internal/protocol"
)

const (
	truthLat  = 36.7538
	truthLng  = 3.0588
	truthYear = 1962
)

func (e *testEnv) SubmitAllPerfect(round int) {
	e.T.Helper()
	for i := 1; i <= testTeamCount; i++ {
		client := fmt.Sprintf("client-%02d-a", i)
		if err := e.Submit(i, client, truthLat, truthLng, truthYear, fmt.Sprintf("req-r%d-t%d", round, i)); err != nil {
			e.T.Fatalf("submit team %d round %d: %v", i, round, err)
		}
	}
}

func revealSubmission(t *testing.T, f frame, teamID string) protocol.TeamRoundSubmission {
	t.Helper()
	var data protocol.RoundRevealData
	if err := json.Unmarshal(f.Data, &data); err != nil {
		t.Fatalf("reveal data: %v", err)
	}
	for _, s := range data.Submissions {
		if s.TeamID == teamID {
			return s
		}
	}
	t.Fatalf("team %s missing from reveal", teamID)
	return protocol.TeamRoundSubmission{}
}

func revealData(t *testing.T, f frame) protocol.RoundRevealData {
	t.Helper()
	var data protocol.RoundRevealData
	if err := json.Unmarshal(f.Data, &data); err != nil {
		t.Fatalf("reveal data: %v", err)
	}
	return data
}

func (e *testEnv) DBInt(query string, args ...any) int {
	e.T.Helper()
	var n int
	if err := e.Pool.QueryRow(context.Background(), query, args...).Scan(&n); err != nil {
		e.T.Fatalf("query %q: %v", query, err)
	}
	return n
}

func TestStageImageReadyAcceptedButPilotCommandsRejected(t *testing.T) {
	env := newEnv(t)
	env.CreateSession("LOBBY", 100, 1, 90, []int{2})
	env.Start()
	payload, _ := json.Marshal(protocol.ImageReadyReq{SessionID: env.SessionID, Round: 1})
	err := env.Mgr.Command(context.Background(), engine.ClientCommand{
		SessionID: env.SessionID, SocketID: "stage:one", ClientID: "stage-client",
		Scope: protocol.ScopeStage, Type: "image_ready", Payload: payload,
	})
	if err != nil {
		t.Fatalf("stage image_ready should be accepted: %v", err)
	}
	claim, _ := json.Marshal(protocol.ClaimPilotReq{SessionID: env.SessionID})
	err = env.Mgr.Command(context.Background(), engine.ClientCommand{
		SessionID: env.SessionID, SocketID: "stage:one", ClientID: "stage-client",
		Scope: protocol.ScopeStage, Type: "claim_pilot", Payload: claim,
	})
	if err == nil {
		t.Fatal("stage claim_pilot must remain rejected")
	}
}

func TestMultiTabBatchClaimsExactlyOnePilot(t *testing.T) {
	env := newEnv(t)
	env.CreateSession("LOBBY", 100, 1, 90, []int{2})
	env.Start()
	// Five tabs arrive together after Start (the load-test pattern). Exactly
	// one must become the pilot; the rest are watchers.
	for _, suffix := range []string{"a", "b", "c", "d", "e"} {
		env.ConnectTeam(1, suffix)
	}
	env.Sync()
	pilots := 0
	for _, suffix := range []string{"a", "b", "c", "d", "e"} {
		snap := env.Snapshot(1, "client-01-"+suffix)
		if snap.Role == protocol.RolePilot {
			pilots++
		}
		if snap.Seat == nil || snap.Seat.Status != protocol.SeatOccupied {
			t.Fatalf("tab %s snapshot has no occupied seat: %+v", suffix, snap.Seat)
		}
	}
	if pilots != 1 {
		t.Fatalf("batch of five tabs produced %d pilots, want exactly 1", pilots)
	}
}

func TestS1FullSessionSettlesAtomically(t *testing.T) {
	env := newEnv(t)
	env.CreateSession("LOBBY", 150, 3, 90, []int{2, 2, 2})
	env.ConnectAllTeams()
	env.Start()

	env.ReadyAll(1)
	env.WaitActive()

	for round := 1; round <= 3; round++ {
		if got := env.CurrentRound(); got != round {
			t.Fatalf("round = %d, want %d", got, round)
		}
		env.SubmitAllPerfect(round)
		env.WaitEarlyClose()

		rev := revealData(t, *env.LastFrame("round_reveal"))
		if rev.Round != round {
			t.Fatalf("reveal round = %d, want %d", rev.Round, round)
		}
		submitted := 0
		for _, s := range rev.Submissions {
			if s.Submitted {
				submitted++
			}
		}
		if submitted != testTeamCount {
			t.Fatalf("round %d reveal has %d submitted pins, want %d", round, submitted, testTeamCount)
		}
		if round == 1 {
			snap := env.Snapshot(1, "client-01-a")
			if snap.State != protocol.SessionRoundReveal || snap.Reveal == nil || snap.Reveal.Truth.PlaceName == "" {
				t.Fatalf("snapshot during reveal missing reveal data: %+v", snap)
			}
			if len(snap.Reveal.Submissions) != testTeamCount {
				t.Fatalf("snapshot reveal submissions = %d", len(snap.Reveal.Submissions))
			}
		}
		if round < 3 {
			env.NextRound(round + 1)
		}
	}
	// Last reveal ends -> SESSION_COMPLETE.
	env.Advance(10 * time.Second)
	if state := env.State(); state != protocol.SessionComplete {
		t.Fatalf("state = %s, want SESSION_COMPLETE", state)
	}
	if n := env.CountFrames("session_complete"); n != testTeamCount {
		t.Fatalf("session_complete frames = %d, want %d", n, testTeamCount)
	}
	var complete protocol.SessionCompleteData
	if err := json.Unmarshal(env.LastFrame("session_complete").Data, &complete); err != nil {
		t.Fatal(err)
	}
	if len(complete.Standings) != testTeamCount || len(complete.Rounds) != 3 {
		t.Fatalf("session_complete standings=%d rounds=%d", len(complete.Standings), len(complete.Rounds))
	}
	for _, r := range complete.Rounds {
		if r.SummaryImageURL == "" || r.Truth.PlaceName == "" {
			t.Fatalf("session_complete round %d missing summary/truth: %+v", r.Round, r)
		}
	}
	if !strings.HasPrefix(complete.Rounds[0].SummaryImageURL, "/media/summary/") {
		t.Fatalf("summary url not relative: %q", complete.Rounds[0].SummaryImageURL)
	}

	// Every session_score ledger row is exactly +150 (perfect 3x k=2 rounds).
	if n := env.DBInt(`SELECT COUNT(*) FROM points_ledger WHERE kind='session_score' AND delta = 150`); n != testTeamCount {
		t.Fatalf("session_score rows with delta 150 = %d, want %d", n, testTeamCount)
	}
	if n := env.DBInt(`SELECT COUNT(*) FROM teams WHERE points = 150`); n != testTeamCount {
		t.Fatalf("teams at 150 points = %d, want %d", n, testTeamCount)
	}
	lobby, err := env.Mgr.Lobby(context.Background(), "team-01")
	if err != nil {
		t.Fatal(err)
	}
	foundCard := false
	for _, card := range lobby.Sessions {
		if card.ID != env.SessionID {
			continue
		}
		foundCard = true
		if card.YourSessionCTFPts == nil || *card.YourSessionCTFPts != 150 {
			t.Fatalf("lobby session card points = %v, want 150", card.YourSessionCTFPts)
		}
	}
	if !foundCard {
		t.Fatal("completed session missing from lobby schedule")
	}
	if lobby.YourCTFPoints == nil || *lobby.YourCTFPoints != 150 || lobby.YourRank == nil || *lobby.YourRank != 1 {
		t.Fatalf("lobby own points/rank = %v/%v, want 150/1", lobby.YourCTFPoints, lobby.YourRank)
	}
	if n := env.DBInt(`SELECT COUNT(*) FROM scoreboard_push_outbox WHERE target_points = 150 AND succeeded_at IS NULL`); n != testTeamCount {
		t.Fatalf("outbox rows = %d, want %d", n, testTeamCount)
	}
	if n := env.DBInt(`SELECT COUNT(*) FROM round_submissions WHERE submitted`); n != 3*testTeamCount {
		t.Fatalf("submitted rows = %d, want %d", n, 3*testTeamCount)
	}
	// Settlement runs once: a second call must not add points.
	if _, err := env.Ledger.SettleSession(context.Background(), env.SessionID); err != nil {
		t.Fatalf("re-settle: %v", err)
	}
	if n := env.DBInt(`SELECT COUNT(*) FROM points_ledger WHERE kind='session_score'`); n != testTeamCount {
		t.Fatalf("ledger rows after re-settle = %d", n)
	}
	if n := env.DBInt(`SELECT COUNT(*) FROM teams WHERE points = 150`); n != testTeamCount {
		t.Fatalf("points changed on re-settle")
	}
}

func TestS2SubmitIsIdempotentAndLocks(t *testing.T) {
	env := newEnv(t)
	env.CreateSession("LOBBY", 100, 1, 90, []int{2})
	env.ConnectTeam(1, "a")
	env.Start()
	env.ReadyAll(1)
	env.WaitActive()

	if err := env.Submit(1, "client-01-a", 36.0, 3.0, 1960, "req-1"); err != nil {
		t.Fatal(err)
	}
	// A new request id on an already-locked round must be rejected.
	if err := env.Submit(1, "client-01-a", 36.1, 3.1, 1961, "req-2"); err != nil {
		t.Fatal(err)
	}
	// Replaying the original request id returns submit_ack again.
	if err := env.Submit(1, "client-01-a", 36.0, 3.0, 1960, "req-1"); err != nil {
		t.Fatal(err)
	}
	acks := len(env.Frames("submit_ack"))
	if acks != 2 {
		t.Fatalf("submit_ack frames = %d, want 2", acks)
	}
	dup := 0
	for _, f := range env.Frames("error") {
		var e protocol.ErrorData
		_ = json.Unmarshal(f.Data, &e)
		if e.Code == "duplicate" {
			dup++
		}
	}
	if dup != 1 {
		t.Fatalf("duplicate errors = %d, want 1", dup)
	}
	// The stored guess is the first one.
	rev := revealData(t, *(func() *frame {
		env.WaitEarlyClose()
		return env.LastFrame("round_reveal")
	}()))
	sub := revealSubmission(t, frame{Data: mustJSON(t, rev)}, "team-01")
	if sub.Year == nil || *sub.Year != 1960 {
		t.Fatalf("locked year = %v, want 1960", sub.Year)
	}
}

func mustJSON(t *testing.T, v any) json.RawMessage {
	t.Helper()
	raw, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	return raw
}

func TestS3SubmitWithinGraceAccepted(t *testing.T) {
	env := newEnv(t)
	env.CreateSession("LOBBY", 100, 1, 30, []int{2})
	env.ConnectTeam(1, "a")
	env.Start()
	env.ReadyAll(1)
	env.WaitActive()

	env.Advance(30*time.Second + 600*time.Millisecond)
	if err := env.Submit(1, "client-01-a", truthLat, truthLng, truthYear, "grace-ok"); err != nil {
		t.Fatal(err)
	}
	acks := env.Frames("submit_ack")
	if len(acks) != 1 {
		t.Fatalf("submit_ack frames = %d, want 1", len(acks))
	}
}

func TestS4SubmitAfterGraceRejected(t *testing.T) {
	env := newEnv(t)
	env.CreateSession("LOBBY", 100, 1, 30, []int{2})
	env.ConnectTeam(1, "a")
	env.Start()
	env.ReadyAll(1)
	env.WaitActive()

	env.Advance(30*time.Second + 600*time.Millisecond)
	// Jump past the grace without firing the deadline timer yet.
	env.Clock.SetNow(env.Clock.Now().Add(300 * time.Millisecond))
	if err := env.Submit(1, "client-01-a", truthLat, truthLng, truthYear, "too-late"); err != nil {
		t.Fatal(err)
	}
	found := false
	for _, f := range env.Frames("error") {
		var e protocol.ErrorData
		_ = json.Unmarshal(f.Data, &e)
		if e.Code == "too_late" {
			found = true
		}
	}
	if !found {
		t.Fatal("expected too_late error")
	}
	if len(env.Frames("submit_ack")) != 0 {
		t.Fatal("late submit must not be acknowledged")
	}
}

func TestS5AutoSubmitCachedDraft(t *testing.T) {
	env := newEnv(t)
	env.CreateSession("LOBBY", 100, 1, 30, []int{2})
	env.ConnectTeam(1, "a")
	env.Start()
	env.ReadyAll(1)
	env.WaitActive()

	lat, lng, year := truthLat, truthLng, truthYear
	if err := env.PilotUpdate(1, "client-01-a", &lat, &lng, &year); err != nil {
		t.Fatal(err)
	}
	env.WaitDeadline()

	rev := revealData(t, *env.LastFrame("round_reveal"))
	sub := revealSubmission(t, frame{Data: mustJSON(t, rev)}, "team-01")
	if !sub.Submitted || !sub.AutoSubmitted {
		t.Fatalf("auto submit flags: submitted=%v auto=%v", sub.Submitted, sub.AutoSubmitted)
	}
	if sub.WeightedPts <= 0 {
		t.Fatalf("auto-submitted draft should score, got %v", sub.WeightedPts)
	}
	if n := env.DBInt(`SELECT COUNT(*) FROM round_submissions WHERE submitted AND auto_submitted`); n != 1 {
		t.Fatalf("auto_submitted rows = %d, want 1", n)
	}
}

func TestS6PinWithoutYearScoresZero(t *testing.T) {
	env := newEnv(t)
	env.CreateSession("LOBBY", 100, 1, 30, []int{2})
	env.ConnectTeam(1, "a")
	env.Start()
	env.ReadyAll(1)
	env.WaitActive()

	lat, lng := truthLat, truthLng
	if err := env.PilotUpdate(1, "client-01-a", &lat, &lng, nil); err != nil {
		t.Fatal(err)
	}
	env.WaitDeadline()

	sub := revealSubmission(t, frame{Data: mustJSON(t, revealData(t, *env.LastFrame("round_reveal")))}, "team-01")
	if sub.Submitted {
		t.Fatal("incomplete draft must not be submitted")
	}
	if sub.LocPts != 0 || sub.YearPts != 0 || sub.WeightedPts != 0 {
		t.Fatalf("zero score expected, got %+v", sub)
	}
}

func TestS7EarlyCloseDoesNotWaitForOfflineTeams(t *testing.T) {
	env := newEnv(t)
	env.CreateSession("LOBBY", 100, 1, 120, []int{2})
	for i := 1; i <= 10; i++ {
		env.ConnectTeam(i, "a")
	}
	env.Start()
	env.ReadyAll(1)
	env.WaitActive()

	for i := 1; i <= 10; i++ {
		if err := env.Submit(i, fmt.Sprintf("client-%02d-a", i), truthLat, truthLng, truthYear, fmt.Sprintf("early-%d", i)); err != nil {
			t.Fatal(err)
		}
	}
	if len(env.Frames("round_reveal")) != 0 {
		t.Fatal("round closed before the 2 s buffer")
	}
	env.Advance(2 * time.Second)
	if state := env.State(); state != protocol.SessionRoundReveal {
		t.Fatalf("state = %s, want ROUND_REVEAL after 2 s buffer", state)
	}
	// Six offline teams did not block; they simply have no pins.
	rev := revealData(t, *env.LastFrame("round_reveal"))
	submitted := 0
	for _, s := range rev.Submissions {
		if s.Submitted {
			submitted++
		}
	}
	if submitted != 10 {
		t.Fatalf("submitted pins = %d, want 10", submitted)
	}
}

func TestS8LateJoinerGetsSnapshotAndScoresOnlyCurrentRound(t *testing.T) {
	env := newEnv(t)
	env.CreateSession("LOBBY", 150, 3, 90, []int{2, 2, 2})
	for i := 1; i <= 15; i++ {
		env.ConnectTeam(i, "a")
	}
	env.Start()
	env.ReadyAll(1)
	env.WaitActive()

	for round := 1; round <= 2; round++ {
		for i := 1; i <= 15; i++ {
			if err := env.Submit(i, fmt.Sprintf("client-%02d-a", i), truthLat, truthLng, truthYear, fmt.Sprintf("r%d-%d", round, i)); err != nil {
				t.Fatal(err)
			}
		}
		env.WaitEarlyClose()
		next := round + 1
		env.ReadyAll(next)
		env.Advance(10 * time.Second)
		if state := env.State(); state != protocol.SessionRoundActive {
			t.Fatalf("round %d did not start: %s", next, state)
		}
	}

	// Late joiner enters during round 3.
	client := env.ConnectTeam(16, "late")
	snap := env.Snapshot(16, client)
	if snap.State != protocol.SessionRoundActive || snap.Round != 3 {
		t.Fatalf("late snapshot state=%s round=%d", snap.State, snap.Round)
	}
	if snap.Image == nil || snap.Image.URL == "" || snap.Image.IV == "" {
		t.Fatal("late joiner must receive a signed image URL and IV")
	}
	if snap.DecryptKey == nil {
		t.Fatal("late joiner during ROUND_ACTIVE must receive K_r")
	}
	if snap.Role != protocol.RolePilot {
		t.Fatalf("late joiner first tab role = %s, want pilot", snap.Role)
	}

	// Finish round 3 with all 16 (15 + late joiner).
	for i := 1; i <= 15; i++ {
		if err := env.Submit(i, fmt.Sprintf("client-%02d-a", i), truthLat, truthLng, truthYear, fmt.Sprintf("r3-%d", i)); err != nil {
			t.Fatal(err)
		}
	}
	if err := env.Submit(16, client, truthLat, truthLng, truthYear, "r3-16"); err != nil {
		t.Fatal(err)
	}
	env.WaitEarlyClose()
	env.Advance(10 * time.Second)
	if state := env.State(); state != protocol.SessionComplete {
		t.Fatalf("state = %s, want complete", state)
	}
	if n := env.DBInt(`SELECT COUNT(*) FROM round_submissions WHERE team_id='team-16' AND round_num IN (1,2) AND NOT submitted`); n != 2 {
		t.Fatalf("team-16 missed rounds rows = %d, want 2", n)
	}
	if n := env.DBInt(`SELECT COUNT(*) FROM round_submissions WHERE team_id='team-16' AND round_num=3 AND submitted`); n != 1 {
		t.Fatalf("team-16 round 3 submitted = %d, want 1", n)
	}
	// One perfect round of three -> 50 CTF points.
	var points int
	if err := env.Pool.QueryRow(context.Background(), `SELECT points FROM teams WHERE id='team-16'`).Scan(&points); err != nil {
		t.Fatal(err)
	}
	if points != 50 {
		t.Fatalf("team-16 points = %d, want 50", points)
	}
}

func TestS24SingleLiveSessionInvariant(t *testing.T) {
	env := newEnv(t)
	first := env.CreateSession("LOBBY", 100, 1, 90, []int{2})
	secondImage := env.Images[0]
	_ = secondImage
	env.SeedImages(2)
	second := env.CreateSession("LOBBY", 100, 1, 90, []int{2})
	if second == first {
		t.Fatal("second session not created")
	}
	env.SessionID = first
	env.Start()
	if err := env.Mgr.StartSession(context.Background(), second, "admin", "second"); err == nil {
		t.Fatal("starting a second live session must fail")
	}
	// PostgreSQL partial unique index is the ultimate guard.
	_, err := env.Pool.Exec(context.Background(), `UPDATE sessions SET state='COUNTDOWN' WHERE id=$1::uuid`, second)
	if err == nil {
		t.Fatal("direct second-live update must violate the partial unique index")
	}
	_ = engine.ErrAlreadyLive
}
