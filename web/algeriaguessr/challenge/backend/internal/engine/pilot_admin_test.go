package engine_test

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"
	"time"

	"algeriaguessr/internal/db"
	"algeriaguessr/internal/engine"
	"algeriaguessr/internal/ledger"
	"algeriaguessr/internal/protocol"
	"algeriaguessr/internal/rules"
)

func (e *testEnv) errorCodes() map[string]int {
	out := map[string]int{}
	for _, f := range e.Frames("error") {
		var data protocol.ErrorData
		if err := json.Unmarshal(f.Data, &data); err == nil {
			out[data.Code]++
		}
	}
	return out
}

func TestS9VoluntaryHandOffRestoresDraft(t *testing.T) {
	env := newEnv(t)
	env.CreateSession("LOBBY", 100, 1, 90, []int{2})
	a := env.ConnectTeam(1, "a")
	b := env.ConnectTeam(1, "b")
	env.Start()
	env.ReadyAll(1)
	env.WaitActive()

	lat, lng, year := 35.5, 2.5, 1955
	if err := env.PilotUpdate(1, a, &lat, &lng, &year); err != nil {
		t.Fatal(err)
	}
	if err := env.Command(1, a, "hand_off_pilot", protocol.HandOffPilotReq{SessionID: env.SessionID}); err != nil {
		t.Fatal(err)
	}
	snap := env.Snapshot(1, b)
	if snap.Seat == nil || snap.Seat.Status != protocol.SeatVacant {
		t.Fatalf("seat after hand off = %+v", snap.Seat)
	}
	if err := env.Command(1, b, "claim_pilot", protocol.ClaimPilotReq{SessionID: env.SessionID}); err != nil {
		t.Fatal(err)
	}
	snap = env.Snapshot(1, b)
	if snap.Role != protocol.RolePilot || snap.Seat == nil || snap.Seat.Status != protocol.SeatOccupied {
		t.Fatalf("watcher did not become pilot: role=%s seat=%+v", snap.Role, snap.Seat)
	}
	if snap.Draft == nil || snap.Draft.Year == nil || *snap.Draft.Year != 1955 {
		t.Fatalf("draft not restored: %+v", snap.Draft)
	}
	// The claiming tab received a snapshot with the cached draft.
	found := false
	for _, f := range env.Rec.framesForSocket("team:team-01:" + b) {
		if f.Type != "session_snapshot" {
			continue
		}
		var s protocol.SessionSnapshotData
		if err := json.Unmarshal(f.Data, &s); err == nil && s.Draft != nil && s.Draft.Year != nil && *s.Draft.Year == 1955 {
			found = true
		}
	}
	if !found {
		t.Fatal("claim_pilot did not send session_snapshot with the cached draft")
	}
}

func TestS10DisconnectHoldAndF5Reclaim(t *testing.T) {
	env := newEnv(t)
	env.CreateSession("LOBBY", 100, 1, 90, []int{2})
	a := env.ConnectTeam(1, "a")
	b := env.ConnectTeam(1, "b")
	env.Start()
	env.ReadyAll(1)
	env.WaitActive()

	env.DisconnectTeam(1, a)
	// Watcher cannot claim during the 15 s hold.
	if err := env.Command(1, b, "claim_pilot", protocol.ClaimPilotReq{SessionID: env.SessionID}); err != nil {
		t.Fatal(err)
	}
	if env.errorCodes()["seat_held"] != 1 {
		t.Fatalf("expected seat_held rejection, errors=%v", env.errorCodes())
	}
	// Original tab reconnects with the same client_id: seamless auto-reclaim.
	env.ConnectTeam(1, "a")
	snap := env.Snapshot(1, a)
	if snap.Role != protocol.RolePilot {
		t.Fatalf("F5 reclaim role = %s, want pilot", snap.Role)
	}
}

func TestS11TakeOverAfterHoldRestoresDraft(t *testing.T) {
	env := newEnv(t)
	env.CreateSession("LOBBY", 100, 1, 90, []int{2})
	a := env.ConnectTeam(1, "a")
	b := env.ConnectTeam(1, "b")
	env.Start()
	env.ReadyAll(1)
	env.WaitActive()

	lat, lng, year := 34.0, 1.0, 1930
	if err := env.PilotUpdate(1, a, &lat, &lng, &year); err != nil {
		t.Fatal(err)
	}
	env.DisconnectTeam(1, a)
	env.Advance(15 * time.Second)
	if err := env.Command(1, b, "claim_pilot", protocol.ClaimPilotReq{SessionID: env.SessionID}); err != nil {
		t.Fatal(err)
	}
	snap := env.Snapshot(1, b)
	if snap.Role != protocol.RolePilot {
		t.Fatalf("role = %s, want pilot after hold", snap.Role)
	}
	if snap.Draft == nil || snap.Draft.Lat == nil || *snap.Draft.Lat != 34.0 {
		t.Fatalf("draft not restored: %+v", snap.Draft)
	}
}

func TestS12NonPilotCommandsRejected(t *testing.T) {
	env := newEnv(t)
	env.CreateSession("LOBBY", 100, 1, 90, []int{2})
	a := env.ConnectTeam(1, "a")
	b := env.ConnectTeam(1, "b")
	env.Start()
	env.ReadyAll(1)
	env.WaitActive()
	_ = a

	if err := env.Submit(1, b, truthLat, truthLng, truthYear, "watcher-submit"); err != nil {
		t.Fatal(err)
	}
	lat, lng, year := 30.0, 0.0, 1900
	if err := env.PilotUpdate(1, b, &lat, &lng, &year); err != nil {
		t.Fatal(err)
	}
	if err := env.Command(1, b, "hand_off_pilot", protocol.HandOffPilotReq{SessionID: env.SessionID}); err != nil {
		t.Fatal(err)
	}
	if n := env.errorCodes()["not_pilot"]; n != 3 {
		t.Fatalf("not_pilot rejections = %d, want 3 (%v)", n, env.errorCodes())
	}
	if len(env.Frames("submit_ack")) != 0 {
		t.Fatal("watcher submit must not be acknowledged")
	}
}

func TestS13PauseResumeRestoresRemainingTime(t *testing.T) {
	env := newEnv(t)
	env.CreateSession("LOBBY", 100, 1, 90, []int{2})
	env.ConnectTeam(1, "a")
	env.Start()
	env.ReadyAll(1)
	env.WaitActive()

	env.Advance(20 * time.Second)
	if err := env.Mgr.Pause(context.Background(), env.SessionID, "admin", "test pause"); err != nil {
		t.Fatal(err)
	}
	snap := env.Snapshot(1, "client-01-a")
	if snap.State != protocol.SessionPaused {
		t.Fatalf("state = %s, want PAUSED", snap.State)
	}
	if snap.PausedRemainingMs == nil || *snap.PausedRemainingMs < 69000 || *snap.PausedRemainingMs > 71000 {
		t.Fatalf("paused remaining = %v, want ~70000", snap.PausedRemainingMs)
	}
	env.Advance(100 * time.Second)
	if state := env.Snapshot(1, "client-01-a").State; state != protocol.SessionPaused {
		t.Fatalf("timer moved while paused: %s", state)
	}
	if err := env.Mgr.Resume(context.Background(), env.SessionID, "admin", "test resume"); err != nil {
		t.Fatal(err)
	}
	snap = env.Snapshot(1, "client-01-a")
	if snap.State != protocol.SessionRoundActive || snap.DeadlineAt == nil {
		t.Fatalf("resume state=%s deadline=%v", snap.State, snap.DeadlineAt)
	}
	if delta := *snap.DeadlineAt - env.Clock.Now().UnixMilli(); delta < 69000 || delta > 71000 {
		t.Fatalf("resumed deadline delta = %d ms, want ~70000", delta)
	}
	env.Advance(69 * time.Second)
	if state := env.Snapshot(1, "client-01-a").State; state != protocol.SessionRoundActive {
		t.Fatalf("closed early at %s", state)
	}
	env.Advance(2 * time.Second)
	if state := env.Snapshot(1, "client-01-a").State; state != protocol.SessionRoundReveal {
		t.Fatalf("did not close after remaining time: %s", state)
	}
}

func TestS14ExtendShiftsDeadline(t *testing.T) {
	env := newEnv(t)
	env.CreateSession("LOBBY", 100, 1, 90, []int{2})
	env.ConnectTeam(1, "a")
	env.Start()
	env.ReadyAll(1)
	env.WaitActive()

	before := env.Snapshot(1, "client-01-a")
	if before.DeadlineAt == nil {
		t.Fatal("no deadline")
	}
	if err := env.Mgr.Extend(context.Background(), env.SessionID, "admin", "extend test", 60); err != nil {
		t.Fatal(err)
	}
	after := env.Snapshot(1, "client-01-a")
	if after.DeadlineAt == nil || *after.DeadlineAt-*before.DeadlineAt != 60000 {
		t.Fatalf("deadline shift = %v, want 60000 ms", after.DeadlineAt)
	}
	found := false
	for _, f := range env.Frames("round_extended") {
		var data protocol.RoundExtendedData
		if err := json.Unmarshal(f.Data, &data); err == nil && data.AddedS == 60 {
			found = true
		}
	}
	if !found {
		t.Fatal("round_extended frame missing")
	}
	env.Advance(149 * time.Second)
	if state := env.Snapshot(1, "client-01-a").State; state != protocol.SessionRoundActive {
		t.Fatalf("round closed before extended deadline: %s", state)
	}
	env.Advance(2 * time.Second)
	if state := env.Snapshot(1, "client-01-a").State; state != protocol.SessionRoundReveal {
		t.Fatalf("round did not close after extended deadline: %s", state)
	}
}

func TestS15VoidRoundMidSessionExcludedFromMax(t *testing.T) {
	env := newEnv(t)
	env.CreateSession("LOBBY", 150, 3, 90, []int{2, 2, 2})
	env.ConnectAllTeams()
	env.Start()
	env.ReadyAll(1)
	env.WaitActive()

	if err := env.Mgr.VoidRound(context.Background(), env.SessionID, "admin", "bad photo", 1); err != nil {
		t.Fatal(err)
	}
	if n := env.DBInt(`SELECT COUNT(*) FROM session_rounds WHERE round_num=1 AND voided`); n != 1 {
		t.Fatalf("round 1 not voided in DB")
	}
	// Voiding the live round advances directly to round 2's prepare window.
	env.ReadyAll(2)
	env.Sync()
	if state := env.State(); state != protocol.SessionRoundActive {
		env.Advance(3 * time.Second)
	}
	if got := env.CurrentRound(); got != 2 {
		t.Fatalf("advanced to round %d, want 2", got)
	}
	env.SubmitAllPerfect(2)
	env.WaitEarlyClose()
	env.NextRound(3)
	env.SubmitAllPerfect(3)
	env.WaitEarlyClose()
	env.Advance(10 * time.Second)
	if state := env.State(); state != protocol.SessionComplete {
		t.Fatalf("state = %s", state)
	}
	// Two non-voided perfect rounds: 150 * 4000/4000.
	if n := env.DBInt(`SELECT COUNT(*) FROM points_ledger WHERE kind='session_score' AND delta=150`); n != testTeamCount {
		t.Fatalf("session scores = %d, want %d", n, testTeamCount)
	}
}

func TestS16RetroactiveVoidRecalculatesAndWritesDiff(t *testing.T) {
	env := newEnv(t)
	env.CreateSession("LOBBY", 150, 4, 90, []int{2, 2, 3, 4})
	env.ConnectTeam(1, "a")
	env.Start()
	env.ReadyAll(1)
	env.WaitActive()

	guesses := []struct {
		lat, lng float64
		year     int
	}{
		{36.4, 3.0, 1962},
		{37.0, 3.0, 1955},
		{35.9, 3.2, 1962},
		{36.75, 3.05, 1962},
	}
	for round := 1; round <= 4; round++ {
		g := guesses[round-1]
		if err := env.Submit(1, "client-01-a", g.lat, g.lng, g.year, "retro"); err != nil {
			t.Fatal(err)
		}
		env.WaitEarlyClose()
		if round < 4 {
			env.NextRound(round + 1)
		}
	}
	env.Advance(10 * time.Second)
	if state := env.State(); state != protocol.SessionComplete {
		t.Fatalf("state = %s", state)
	}

	var oldPoints int
	if err := env.Pool.QueryRow(context.Background(), `SELECT points FROM teams WHERE id='team-01'`).Scan(&oldPoints); err != nil {
		t.Fatal(err)
	}
	oldT2 := env.DBInt(`SELECT COALESCE(SUM(round_t2),0) FROM round_submissions WHERE team_id='team-01'`)
	round4T2 := env.DBInt(`SELECT round_t2 FROM round_submissions WHERE team_id='team-01' AND round_num=4`)
	oldMax := 1000 * (2 + 2 + 3 + 4)
	newMax := oldMax - 4000
	expected := rules.SessionCTFPts(150, oldT2-round4T2, newMax)
	if oldPoints != rules.SessionCTFPts(150, oldT2, oldMax) {
		t.Fatalf("initial points = %d, expected %d", oldPoints, rules.SessionCTFPts(150, oldT2, oldMax))
	}

	if err := env.Mgr.VoidRound(context.Background(), env.SessionID, "admin", "answer proven wrong", 4); err != nil {
		t.Fatal(err)
	}
	var newPoints int
	if err := env.Pool.QueryRow(context.Background(), `SELECT points FROM teams WHERE id='team-01'`).Scan(&newPoints); err != nil {
		t.Fatal(err)
	}
	if newPoints != expected {
		t.Fatalf("recalculated points = %d, expected %d", newPoints, expected)
	}
	if newPoints == oldPoints {
		t.Fatal("test needs a score change")
	}
	var reason string
	var delta int
	if err := env.Pool.QueryRow(context.Background(), `SELECT reason, delta FROM points_ledger
		WHERE team_id='team-01' AND kind='admin_adjust' ORDER BY id DESC LIMIT 1`).Scan(&reason, &delta); err != nil {
		t.Fatal(err)
	}
	if reason != "Round 4 voided — session recalculated" {
		t.Fatalf("reason = %q", reason)
	}
	if delta != expected-oldPoints {
		t.Fatalf("delta = %d, want %d", delta, expected-oldPoints)
	}
	var totalT2 int
	if err := env.Pool.QueryRow(context.Background(), `SELECT total_game_t2 FROM teams WHERE id='team-01'`).Scan(&totalT2); err != nil {
		t.Fatal(err)
	}
	if totalT2 != oldT2-round4T2 {
		t.Fatalf("total_game_t2 = %d, want %d", totalT2, oldT2-round4T2)
	}
	if n := env.DBInt(`SELECT COUNT(*) FROM scoreboard_push_outbox WHERE target_points = $1`, expected); n == 0 {
		t.Fatal("recalculated score not enqueued to the outbox")
	}
}

func TestS17VoidSessionReversesIdempotently(t *testing.T) {
	env := newEnv(t)
	env.CreateSession("LOBBY", 150, 3, 90, []int{2, 2, 2})
	env.ConnectAllTeams()
	env.Start()
	env.ReadyAll(1)
	env.WaitActive()
	for round := 1; round <= 3; round++ {
		env.SubmitAllPerfect(round)
		env.WaitEarlyClose()
		if round < 3 {
			env.NextRound(round + 1)
		}
	}
	env.Advance(10 * time.Second)
	if state := env.State(); state != protocol.SessionComplete {
		t.Fatalf("state = %s", state)
	}
	if err := env.Mgr.VoidSession(context.Background(), env.SessionID, "admin", "session cancelled"); err != nil {
		t.Fatal(err)
	}
	if n := env.DBInt(`SELECT COUNT(*) FROM points_ledger WHERE kind='void_reversal'`); n != testTeamCount {
		t.Fatalf("void_reversal rows = %d, want %d", n, testTeamCount)
	}
	if n := env.DBInt(`SELECT COUNT(*) FROM teams WHERE points <> 0`); n != 0 {
		t.Fatalf("teams with non-zero points after void = %d", n)
	}
	if n := env.DBInt(`SELECT COUNT(*) FROM scoreboard_push_outbox WHERE target_points = 0`); n < testTeamCount {
		t.Fatalf("zero outbox pushes = %d", n)
	}
	err := env.Mgr.VoidSession(context.Background(), env.SessionID, "admin", "again")
	if !errors.Is(err, ledger.ErrAlreadyVoided) {
		t.Fatalf("second void error = %v, want ErrAlreadyVoided", err)
	}
	if n := env.DBInt(`SELECT COUNT(*) FROM points_ledger WHERE kind='void_reversal'`); n != testTeamCount {
		t.Fatalf("second void duplicated reversal rows: %d", n)
	}
}

func TestS18DisqualifyAndUndisqualify(t *testing.T) {
	env := newEnv(t)
	env.CreateSession("LOBBY", 100, 1, 90, []int{2})
	env.ConnectAllTeams()
	env.Start()
	env.ReadyAll(1)
	env.WaitActive()
	env.SubmitAllPerfect(1)
	env.WaitEarlyClose()
	env.Advance(10 * time.Second)
	if state := env.State(); state != protocol.SessionComplete {
		t.Fatalf("state = %s", state)
	}

	if _, err := env.Ledger.SetDQ(context.Background(), "team-01", true, "admin", "cheating"); err != nil {
		t.Fatal(err)
	}
	var newest int
	if err := env.Pool.QueryRow(context.Background(), `SELECT target_points FROM scoreboard_push_outbox
		WHERE team_id='team-01' ORDER BY id DESC LIMIT 1`).Scan(&newest); err != nil {
		t.Fatal(err)
	}
	if newest != 0 {
		t.Fatalf("DQ push target = %d, want 0", newest)
	}
	board, err := env.Ledger.Leaderboard(context.Background(), "")
	if err != nil {
		t.Fatal(err)
	}
	for _, row := range board {
		if row.TeamID == "team-01" {
			t.Fatal("disqualified team still on the leaderboard")
		}
	}
	// Re-reading an already-settled session (the retro-void/rebroadcast path)
	// must also omit the disqualified team from the summary standings.
	settled, err := env.Ledger.SettleSession(context.Background(), env.SessionID)
	if err != nil {
		t.Fatal(err)
	}
	for _, s := range settled.Standings {
		if s.TeamID == "team-01" {
			t.Fatal("disqualified team still in session standings")
		}
	}
	var internal int
	if err := env.Pool.QueryRow(context.Background(), `SELECT points FROM teams WHERE id='team-01'`).Scan(&internal); err != nil {
		t.Fatal(err)
	}
	if internal != 100 {
		t.Fatalf("DQ must preserve internal points, got %d", internal)
	}

	if _, err := env.Ledger.SetDQ(context.Background(), "team-01", false, "admin", "appeal accepted"); err != nil {
		t.Fatal(err)
	}
	if err := env.Pool.QueryRow(context.Background(), `SELECT target_points FROM scoreboard_push_outbox
		WHERE team_id='team-01' ORDER BY id DESC LIMIT 1`).Scan(&newest); err != nil {
		t.Fatal(err)
	}
	if newest != 100 {
		t.Fatalf("un-DQ push target = %d, want 100", newest)
	}
	board, _ = env.Ledger.Leaderboard(context.Background(), "")
	found := false
	for _, row := range board {
		if row.TeamID == "team-01" {
			found = true
		}
	}
	if !found {
		t.Fatal("restored team missing from leaderboard")
	}
}

func TestS19RestartRecoversPausedAndResumesWithFreshKey(t *testing.T) {
	env := newEnv(t)
	env.CreateSession("LOBBY", 150, 2, 90, []int{2, 2})
	env.ConnectAllTeams()
	env.Start()
	env.ReadyAll(1)
	env.WaitActive()
	// Complete round 1 so restart recovery must preserve its results.
	env.SubmitAllPerfect(1)
	env.WaitEarlyClose()
	env.NextRound(2)
	env.Advance(10 * time.Second)

	var oldKey string
	for _, f := range env.Frames("round_go") {
		var data protocol.RoundGoData
		if err := json.Unmarshal(f.Data, &data); err == nil {
			oldKey = data.DecryptKey
		}
	}
	if oldKey == "" {
		t.Fatal("no round_go key captured")
	}

	env.Mgr.Close()
	if n, err := db.RecoverLiveSessions(context.Background(), env.Pool); err != nil || n != 1 {
		t.Fatalf("recover live sessions n=%d err=%v", n, err)
	}

	rec2 := newRecorder()
	mgr2 := engine.NewManager(engine.Deps{
		DB: env.Pool, Store: env.Store, Signer: env.Signer, Ledger: env.Ledger,
		Anticheat: env.Anti, Logger: discardLogger(), Clock: env.Clock,
	})
	mgr2.SetAudience(rec2)
	t.Cleanup(mgr2.Close)
	rec2.add(protocol.ScopeStage, "", "stage-recovery")
	if err := mgr2.LoadRecovered(context.Background()); err != nil {
		t.Fatal(err)
	}
	snap, err := mgr2.Snapshot(context.Background(), env.SessionID, engine.Viewer{Scope: protocol.ScopeStage, ClientID: "stage-recovery"})
	if err != nil {
		t.Fatal(err)
	}
	if snap.State != protocol.SessionPaused {
		t.Fatalf("recovered state = %s, want PAUSED", snap.State)
	}
	if snap.DecryptKey != nil {
		t.Fatal("PAUSED snapshot must not expose K_r")
	}
	if err := mgr2.Resume(context.Background(), env.SessionID, "admin", "resume after crash"); err != nil {
		t.Fatal(err)
	}
	newKey := ""
	for _, f := range rec2.framesOfType("round_go") {
		var data protocol.RoundGoData
		if err := json.Unmarshal(f.Data, &data); err == nil {
			newKey = data.DecryptKey
		}
	}
	if newKey == "" {
		t.Fatal("resume did not broadcast a fresh round_go")
	}
	if newKey == oldKey {
		t.Fatal("resume must generate a fresh K_r")
	}
	var state string
	if err := env.Pool.QueryRow(context.Background(), `SELECT state FROM sessions WHERE id=$1::uuid`, env.SessionID).Scan(&state); err != nil {
		t.Fatal(err)
	}
	if state != "ROUND_ACTIVE" {
		t.Fatalf("DB state after resume = %s", state)
	}
	var completed int
	if err := env.Pool.QueryRow(context.Background(),
		`SELECT COUNT(*) FROM round_submissions WHERE session_id=$1::uuid AND round_num=1 AND submitted`, env.SessionID).Scan(&completed); err != nil {
		t.Fatal(err)
	}
	if completed != testTeamCount {
		t.Fatalf("completed round 1 results lost: %d, want %d", completed, testTeamCount)
	}
}

func TestS23WrongGuessClusterFlags(t *testing.T) {
	env := newEnv(t)
	env.CreateSession("LOBBY", 100, 1, 90, []int{2})
	for i := 1; i <= 4; i++ {
		env.ConnectTeam(i, "a")
	}
	env.Start()
	env.ReadyAll(1)
	env.WaitActive()

	// ~66 km north of truth, two pins 2 km apart -> cluster.
	if err := env.Submit(1, "client-01-a", 37.3500, 3.0588, 1962, "c1"); err != nil {
		t.Fatal(err)
	}
	if err := env.Submit(2, "client-02-a", 37.3680, 3.0588, 1962, "c2"); err != nil {
		t.Fatal(err)
	}
	// Near truth, not flagged even though pins are close.
	if err := env.Submit(3, "client-03-a", 36.7600, 3.0588, 1962, "c3"); err != nil {
		t.Fatal(err)
	}
	if err := env.Submit(4, "client-04-a", 36.7700, 3.0588, 1962, "c4"); err != nil {
		t.Fatal(err)
	}
	env.WaitEarlyClose()

	flagged := map[string]bool{}
	rows, err := env.Pool.Query(context.Background(), `SELECT team_id, evidence FROM anti_cheat_flags WHERE flag_type='wrong_guess_cluster'`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	for rows.Next() {
		var team string
		var raw []byte
		if err := rows.Scan(&team, &raw); err != nil {
			t.Fatal(err)
		}
		flagged[team] = true
		var ev map[string]any
		_ = json.Unmarshal(raw, &ev)
		if ev["peer_team_id"] == nil || ev["guess_distance_km"] == nil {
			t.Fatalf("cluster evidence incomplete: %s", raw)
		}
	}
	if !flagged["team-01"] || !flagged["team-02"] {
		t.Fatalf("far cluster teams not flagged: %v", flagged)
	}
	if flagged["team-03"] || flagged["team-04"] {
		t.Fatalf("near-truth teams must not be flagged: %v", flagged)
	}
}

func TestZeroLeakBeforeRevealAndKeyOnlyAfterGo(t *testing.T) {
	env := newEnv(t)
	env.CreateSession("LOBBY", 100, 1, 90, []int{2})
	client := env.ConnectTeam(1, "a")
	env.AddStage("stage-01")
	env.AddAdmin("admin-01")
	env.Start()
	env.ReadyAll(1)
	env.WaitActive()

	secretLat, secretLng, secretYear := 33.4321, 6.5432, 1945
	if err := env.Submit(1, client, secretLat, secretLng, secretYear, "leak"); err != nil {
		t.Fatal(err)
	}

	frames := env.Rec.framesSnapshot()
	firstGo, firstReveal := -1, -1
	for i, f := range frames {
		if f.Type == "round_go" && firstGo < 0 {
			firstGo = i
		}
		if f.Type == "round_reveal" && firstReveal < 0 {
			firstReveal = i
		}
	}
	if firstGo < 0 {
		t.Fatal("no round_go captured")
	}
	var key string
	var goData protocol.RoundGoData
	_ = json.Unmarshal(frames[firstGo].Data, &goData)
	key = goData.DecryptKey
	if key == "" {
		t.Fatal("round_go has no decrypt key")
	}

	for i := 0; i < firstGo; i++ {
		raw := string(frames[i].Data)
		if strings.Contains(raw, `"decrypt_key"`) || strings.Contains(raw, key) {
			t.Fatalf("frame %s before round_go leaked K_r: %s", frames[i].Type, raw)
		}
	}
	if firstReveal < 0 {
		env.WaitEarlyClose()
		frames = env.Rec.framesSnapshot()
		for i, f := range frames {
			if f.Type == "round_reveal" {
				firstReveal = i
				break
			}
		}
	}
	if firstReveal < 0 {
		t.Fatal("no reveal captured")
	}
	for i := 0; i < firstReveal; i++ {
		raw := string(frames[i].Data)
		for _, forbidden := range []string{`"true_lat"`, `"true_lng"`, `"true_year"`, `"place_name"`, "Place 1", "33.4321", "6.5432", "1945"} {
			if strings.Contains(raw, forbidden) {
				t.Fatalf("frame %s (socket %s) before reveal leaked %q: %s", frames[i].Type, frames[i].SocketID, forbidden, raw)
			}
		}
		if frames[i].Scope == "stage" || frames[i].Scope == "admin" {
			if strings.Contains(raw, "33.4321") || strings.Contains(raw, "6.5432") {
				t.Fatalf("stage/admin frame leaked a team guess: %s", raw)
			}
		}
	}
	revealSeen := false
	for _, f := range frames[firstReveal:] {
		if f.Type == "round_reveal" {
			var rev protocol.RoundRevealData
			if err := json.Unmarshal(f.Data, &rev); err == nil && rev.Truth.PlaceName == "Place 1" && rev.Truth.Year == 1962 {
				revealSeen = true
			}
		}
	}
	if !revealSeen {
		t.Fatal("reveal did not contain the truth")
	}
}
