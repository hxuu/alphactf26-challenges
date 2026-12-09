package engine_test

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"sync"
	"testing"
	"time"

	"algeriaguessr/internal/anticheat"
	"algeriaguessr/internal/engine"
	"algeriaguessr/internal/ledger"
	"algeriaguessr/internal/media"
	"algeriaguessr/internal/protocol"
	"algeriaguessr/internal/testsupport"

	"github.com/jackc/pgx/v5/pgxpool"
)

// --- recorder implements engine.Audience and captures every frame ---

type frame struct {
	SocketID string
	Scope    string
	TeamID   string
	ClientID string
	Type     string
	Data     json.RawMessage
	At       time.Time
}

type recorder struct {
	mu        sync.Mutex
	order     []string
	refs      map[string]engine.SocketRef
	connected map[string]map[string]bool // team -> client
	frames    []frame
}

func newRecorder() *recorder {
	return &recorder{refs: map[string]engine.SocketRef{}, connected: map[string]map[string]bool{}}
}

func (r *recorder) add(scope protocol.Scope, teamID, clientID string) string {
	r.mu.Lock()
	defer r.mu.Unlock()
	id := string(scope) + ":" + teamID + ":" + clientID
	if _, ok := r.refs[id]; !ok {
		r.order = append(r.order, id)
	}
	r.refs[id] = engine.SocketRef{ID: id, Scope: scope, TeamID: teamID, ClientID: clientID}
	if teamID != "" {
		if r.connected[teamID] == nil {
			r.connected[teamID] = map[string]bool{}
		}
		r.connected[teamID][clientID] = true
	}
	return id
}

func (r *recorder) remove(socketID, teamID, clientID string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	delete(r.refs, socketID)
	if teamID != "" {
		if set := r.connected[teamID]; set != nil {
			delete(set, clientID)
			if len(set) == 0 {
				delete(r.connected, teamID)
			}
		}
	}
}

func (r *recorder) Sockets() []engine.SocketRef {
	r.mu.Lock()
	defer r.mu.Unlock()
	out := make([]engine.SocketRef, 0, len(r.order))
	for _, id := range r.order {
		if ref, ok := r.refs[id]; ok {
			out = append(out, ref)
		}
	}
	return out
}

func (r *recorder) record(ref engine.SocketRef, typ string, data any) {
	raw, err := json.Marshal(data)
	if err != nil {
		panic(err)
	}
	r.mu.Lock()
	r.frames = append(r.frames, frame{
		SocketID: ref.ID, Scope: string(ref.Scope), TeamID: ref.TeamID,
		ClientID: ref.ClientID, Type: typ, Data: raw, At: time.Now(),
	})
	r.mu.Unlock()
}

func (r *recorder) Send(socketID, typ string, data any) {
	r.mu.Lock()
	ref, ok := r.refs[socketID]
	r.mu.Unlock()
	if ok {
		r.record(ref, typ, data)
	}
}

func (r *recorder) SendClient(clientID, typ string, data any) {
	r.mu.Lock()
	var targets []engine.SocketRef
	for _, ref := range r.refs {
		if ref.ClientID == clientID {
			targets = append(targets, ref)
		}
	}
	r.mu.Unlock()
	for _, ref := range targets {
		r.record(ref, typ, data)
	}
}

func (r *recorder) SendTeam(teamID, exceptClientID, typ string, data any) {
	r.mu.Lock()
	var targets []engine.SocketRef
	for _, ref := range r.refs {
		if ref.TeamID == teamID && ref.ClientID != exceptClientID {
			targets = append(targets, ref)
		}
	}
	r.mu.Unlock()
	for _, ref := range targets {
		r.record(ref, typ, data)
	}
}

func (r *recorder) Broadcast(typ string, data any) {
	for _, ref := range r.Sockets() {
		r.record(ref, typ, data)
	}
}

func (r *recorder) IsClientConnected(clientID string) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	for team := range r.connected {
		if r.connected[team][clientID] {
			return true
		}
	}
	return false
}

func (r *recorder) ConnectedTeams() map[string]bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	out := map[string]bool{}
	for team, set := range r.connected {
		if len(set) > 0 {
			out[team] = true
		}
	}
	return out
}

func (r *recorder) TeamTabs(teamID string) []string {
	r.mu.Lock()
	defer r.mu.Unlock()
	set := r.connected[teamID]
	out := make([]string, 0, len(set))
	for _, id := range r.order {
		if ref, ok := r.refs[id]; ok && ref.TeamID == teamID && set[ref.ClientID] {
			out = append(out, ref.ClientID)
		}
	}
	return out
}

func (r *recorder) framesOfType(typ string) []frame {
	r.mu.Lock()
	defer r.mu.Unlock()
	var out []frame
	for _, f := range r.frames {
		if f.Type == typ {
			out = append(out, f)
		}
	}
	return out
}

func (r *recorder) framesForSocket(socketID string) []frame {
	r.mu.Lock()
	defer r.mu.Unlock()
	var out []frame
	for _, f := range r.frames {
		if f.SocketID == socketID {
			out = append(out, f)
		}
	}
	return out
}

func (r *recorder) framesSnapshot() []frame {
	r.mu.Lock()
	defer r.mu.Unlock()
	out := make([]frame, len(r.frames))
	copy(out, r.frames)
	return out
}

func discardLogger() *slog.Logger {
	return slog.New(slog.NewTextHandler(io.Discard, nil))
}

func (r *recorder) resetFrames() {
	r.mu.Lock()
	r.frames = nil
	r.mu.Unlock()
}

// --- test environment ---

const testTeamCount = 16

type testEnv struct {
	T         *testing.T
	Pool      *pgxpool.Pool
	Store     *media.Store
	Signer    *media.Signer
	Ledger    *ledger.Ledger
	Anti      *anticheat.Evaluator
	Clock     *engine.FakeClock
	Rec       *recorder
	Mgr       *engine.Manager
	SessionID string
	Images    []string
	DurationS int
	Base      time.Time
}

func newEnv(t *testing.T) *testEnv {
	t.Helper()
	pool := testsupport.DB(t)
	store, signer := testsupport.NewStore(t)
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	clock := engine.NewFakeClock(time.Date(2026, 12, 8, 19, 0, 0, 0, time.UTC))
	rec := newRecorder()
	board := ledger.New(pool)
	anti := anticheat.New(pool, logger)
	mgr := engine.NewManager(engine.Deps{
		DB: pool, Store: store, Signer: signer, Ledger: board,
		Anticheat: anti, Logger: logger, Clock: clock,
	})
	mgr.SetAudience(rec)
	t.Cleanup(func() {
		mgr.Close()
	})
	return &testEnv{
		T: t, Pool: pool, Store: store, Signer: signer, Ledger: board,
		Anti: anti, Clock: clock, Rec: rec, Mgr: mgr, Base: clock.Now(),
	}
}

func (e *testEnv) SeedImages(n int) []string {
	e.T.Helper()
	ids := make([]string, 0, n)
	for i := 0; i < n; i++ {
		ids = append(ids, testsupport.SeedImage(e.T, e.Pool, e.Store,
			fmt.Sprintf("Place %d", i+1), 36.7538, 3.0588, 1962, 16))
	}
	e.Images = ids
	return ids
}

// CreateSession seeds n rounds and returns the session id.
func (e *testEnv) CreateSession(state string, budget int, nRounds int, durationS int, ks []int) string {
	e.T.Helper()
	if len(e.Images) < nRounds {
		e.SeedImages(nRounds)
	}
	imageIDs := e.Images[:nRounds]
	durations := make([]int, nRounds)
	multipliers := make([]float64, nRounds)
	ksCopy := make([]int, nRounds)
	for i := 0; i < nRounds; i++ {
		durations[i] = durationS
		k := 2
		if i < len(ks) {
			k = ks[i]
		}
		ksCopy[i] = k
		multipliers[i] = float64(k) / 2
	}
	e.SessionID = testsupport.InsertSession(e.T, e.Pool, "Session Test", state, budget, imageIDs, durations, multipliers, ksCopy)
	e.DurationS = durationS
	return e.SessionID
}

func (e *testEnv) ConnectTeam(team int, suffix string) string {
	teamID := fmt.Sprintf("team-%02d", team)
	clientID := fmt.Sprintf("client-%02d-%s", team, suffix)
	e.Rec.add(protocol.ScopeTeam, teamID, clientID)
	e.Mgr.OnConnect(context.Background(), clientID, protocol.ScopeTeam, teamID)
	return clientID
}

func (e *testEnv) DisconnectTeam(team int, clientID string) {
	teamID := fmt.Sprintf("team-%02d", team)
	socketID := "team:" + teamID + ":" + clientID
	e.Rec.remove(socketID, teamID, clientID)
	e.Mgr.OnDisconnect(context.Background(), clientID, protocol.ScopeTeam, teamID)
}

func (e *testEnv) AddStage(clientID string) string {
	return e.Rec.add(protocol.ScopeStage, "", clientID)
}

func (e *testEnv) AddAdmin(clientID string) string {
	return e.Rec.add(protocol.ScopeAdmin, "", clientID)
}

func (e *testEnv) ConnectAllTeams() {
	for i := 1; i <= testTeamCount; i++ {
		e.ConnectTeam(i, "a")
	}
}

func (e *testEnv) Start() {
	e.T.Helper()
	if err := e.Mgr.StartSession(context.Background(), e.SessionID, "admin", "test start"); err != nil {
		e.T.Fatalf("start session: %v", err)
	}
}

func (e *testEnv) Advance(d time.Duration) {
	e.Clock.Advance(d)
	if err := e.Mgr.Sync(context.Background(), e.SessionID); err != nil {
		e.T.Fatalf("sync after advance: %v", err)
	}
}

func (e *testEnv) Sync() {
	if err := e.Mgr.Sync(context.Background(), e.SessionID); err != nil {
		e.T.Fatalf("sync: %v", err)
	}
}

func (e *testEnv) Command(team int, clientID, typ string, payload any) error {
	teamID := fmt.Sprintf("team-%02d", team)
	raw, err := json.Marshal(payload)
	if err != nil {
		e.T.Fatal(err)
	}
	return e.Mgr.Command(context.Background(), engine.ClientCommand{
		SessionID: e.SessionID, SocketID: "team:" + teamID + ":" + clientID,
		ClientID: clientID, TeamID: teamID, Scope: protocol.ScopeTeam, Type: typ, Payload: raw,
	})
}

func (e *testEnv) Submit(team int, clientID string, lat, lng float64, year int, requestID string) error {
	return e.Command(team, clientID, "submit", protocol.SubmitReq{
		SessionID: e.SessionID, Round: e.CurrentRound(), Lat: lat, Lng: lng, Year: year, RequestID: requestID,
	})
}

func (e *testEnv) PilotUpdate(team int, clientID string, lat, lng *float64, year *int) error {
	return e.Command(team, clientID, "pilot_update", protocol.PilotUpdateReq{
		SessionID: e.SessionID, Round: e.CurrentRound(), Lat: lat, Lng: lng, Year: year,
	})
}

func (e *testEnv) Ready(team int, clientID string, round int) error {
	return e.Command(team, clientID, "image_ready", protocol.ImageReadyReq{SessionID: e.SessionID, Round: round})
}

func (e *testEnv) ReadyAll(round int) {
	e.T.Helper()
	for i := 1; i <= testTeamCount; i++ {
		clientID := fmt.Sprintf("client-%02d-a", i)
		if err := e.Ready(i, clientID, round); err != nil {
			e.T.Fatalf("image_ready team %d: %v", i, err)
		}
	}
}

func (e *testEnv) Snapshot(team int, clientID string) *protocol.SessionSnapshotData {
	e.T.Helper()
	if team == 0 {
		snap, err := e.Mgr.Snapshot(context.Background(), e.SessionID, engine.Viewer{
			SocketID: "observer", Scope: protocol.ScopeStage, ClientID: clientID,
		})
		if err != nil {
			e.T.Fatalf("snapshot: %v", err)
		}
		return snap
	}
	teamID := fmt.Sprintf("team-%02d", team)
	snap, err := e.Mgr.Snapshot(context.Background(), e.SessionID, engine.Viewer{
		SocketID: "team:" + teamID + ":" + clientID, Scope: protocol.ScopeTeam, TeamID: teamID, ClientID: clientID,
	})
	if err != nil {
		e.T.Fatalf("snapshot: %v", err)
	}
	return snap
}

func (e *testEnv) State() protocol.SessionState {
	return e.Snapshot(0, "observer").State
}

func (e *testEnv) CurrentRound() int {
	snap := e.Snapshot(0, "observer")
	return snap.Round
}

// CountFrames counts frames of a type.
func (e *testEnv) CountFrames(typ string) int { return len(e.Rec.framesOfType(typ)) }

func (e *testEnv) LastFrame(typ string) *frame {
	frames := e.Rec.framesOfType(typ)
	if len(frames) == 0 {
		return nil
	}
	return &frames[len(frames)-1]
}

func (e *testEnv) Frames(typ string) []frame { return e.Rec.framesOfType(typ) }

// WaitActive advances through the countdown and image barrier until the round
// is active. It assumes image_ready was sent for the round.
func (e *testEnv) WaitActive() {
	e.T.Helper()
	if e.State() == protocol.SessionRoundActive {
		return
	}
	e.Advance(10 * time.Second)
	if e.State() == protocol.SessionRoundActive {
		return
	}
	e.Advance(3 * time.Second)
	if e.State() != protocol.SessionRoundActive {
		e.T.Fatalf("session did not become active, state=%s", e.State())
	}
}

// WaitEarlyClose advances through the 2 s early-close buffer.
func (e *testEnv) WaitEarlyClose() {
	e.T.Helper()
	e.Advance(2 * time.Second)
	if e.State() != protocol.SessionRoundReveal {
		e.T.Fatalf("session did not reveal after early close, state=%s", e.State())
	}
}

// WaitDeadline advances through the round deadline + submit grace.
func (e *testEnv) WaitDeadline() {
	e.T.Helper()
	e.Advance(time.Duration(e.DurationS)*time.Second + 800*time.Millisecond)
	if e.State() != protocol.SessionRoundReveal {
		e.T.Fatalf("session did not reveal at deadline, state=%s", e.State())
	}
}

// NextRound advances through reveal + barrier into the next active round.
func (e *testEnv) NextRound(next int) {
	e.T.Helper()
	e.ReadyAll(next)
	e.Advance(10 * time.Second)
	if e.State() != protocol.SessionRoundActive {
		e.Advance(3 * time.Second)
	}
	if e.State() != protocol.SessionRoundActive {
		e.T.Fatalf("next round did not start, state=%s", e.State())
	}
}
