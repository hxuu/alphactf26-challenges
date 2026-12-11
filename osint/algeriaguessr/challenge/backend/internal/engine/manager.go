package engine

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"log/slog"
	"sync"
	"time"

	"algeriaguessr/internal/anticheat"
	"algeriaguessr/internal/config"
	"algeriaguessr/internal/ledger"
	"algeriaguessr/internal/media"
	"algeriaguessr/internal/protocol"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Errors surfaced to admin and player callers.
var (
	ErrNotLive      = errors.New("session is not live")
	ErrNoSession    = errors.New("session not found")
	ErrAlreadyLive  = errors.New("another session is already live")
	ErrNotInLobby   = errors.New("session is not in LOBBY")
	ErrInvalidState = errors.New("invalid state for this action")
)

// Deps are the engine's runtime collaborators.
type Deps struct {
	DB        *pgxpool.Pool
	Store     *media.Store
	Signer    *media.Signer
	Ledger    *ledger.Ledger
	Anticheat *anticheat.Evaluator
	Logger    *slog.Logger
	Clock     Clock

	// LocRadiusKm is the linear location-scoring radius. 0 uses the spec
	// default; production wiring sets the world radius from core.Config.
	LocRadiusKm float64
}

// Manager owns one actor per live/finished session and the encrypted round
// cache that /media/round reads from.
type Manager struct {
	deps Deps

	lifecycleMu sync.Mutex // serialises start/recovery
	mu          sync.Mutex
	actors      map[string]*actor
	liveID      string
	audience    Audience

	cipherMu sync.RWMutex
	ciphers  map[string]roundCipher
}

type roundCipher struct {
	data []byte
	mime string
	at   time.Time
}

func NewManager(deps Deps) *Manager {
	if deps.Logger == nil {
		deps.Logger = slog.Default()
	}
	if deps.Clock == nil {
		deps.Clock = NewRealClock()
	}
	if deps.LocRadiusKm <= 0 {
		deps.LocRadiusKm = config.LocRadiusKm
	}
	return &Manager{
		deps:    deps,
		actors:  make(map[string]*actor),
		ciphers: make(map[string]roundCipher),
	}
}

// SetAudience attaches the realtime hub. Safe to call once at boot.
func (m *Manager) SetAudience(a Audience) { m.audience = a }

func (m *Manager) audienceOrNoop() Audience {
	if m.audience == nil {
		return noopAudience{}
	}
	return m.audience
}

func (m *Manager) Logger() *slog.Logger            { return m.deps.Logger }
func (m *Manager) Clock() Clock                    { return m.deps.Clock }
func (m *Manager) DB() *pgxpool.Pool               { return m.deps.DB }
func (m *Manager) Ledger() *ledger.Ledger          { return m.deps.Ledger }
func (m *Manager) Anticheat() *anticheat.Evaluator { return m.deps.Anticheat }
func (m *Manager) Signer() *media.Signer           { return m.deps.Signer }
func (m *Manager) Store() *media.Store             { return m.deps.Store }

// LiveSessionID returns the current live session, if any.
func (m *Manager) LiveSessionID() string {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.liveID
}

// IsLive reports whether a session currently has a live actor.
func (m *Manager) IsLive(sessionID string) bool {
	return m.LiveSessionID() == sessionID
}

// LoadRecovered loads any PAUSED session into an actor after a restart. The
// caller must have run db.RecoverLiveSessions first.
func (m *Manager) LoadRecovered(ctx context.Context) error {
	rows, err := m.deps.DB.Query(ctx, `SELECT id::text FROM sessions WHERE state = 'PAUSED'`)
	if err != nil {
		return err
	}
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return err
		}
		ids = append(ids, id)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for _, id := range ids {
		a, err := m.newActor(ctx, id, true)
		if err != nil {
			m.deps.Logger.Error("recover session actor", "err", err, "session", id)
			continue
		}
		m.install(a)
		m.deps.Logger.Warn("recovered session into PAUSED", "session", id, "round", a.round)
	}
	return nil
}

// StartSession transitions LOBBY -> COUNTDOWN and begins round 1 preparation.
func (m *Manager) StartSession(ctx context.Context, sessionID, adminID, reason string) error {
	m.lifecycleMu.Lock()
	defer m.lifecycleMu.Unlock()

	if live := m.LiveSessionID(); live != "" && live != sessionID {
		return ErrAlreadyLive
	}
	m.mu.Lock()
	existing := m.actors[sessionID]
	m.mu.Unlock()
	created := false
	if existing == nil {
		a, err := m.newActor(ctx, sessionID, false)
		if err != nil {
			return err
		}
		m.install(a)
		existing = a
		created = true
	}
	err := m.call(ctx, sessionID, actorEvent{kind: evStart, adminID: adminID, reason: reason})
	if err != nil && created {
		existing.stop()
		m.remove(existing)
	}
	return err
}

// Pause freezes the monotonic timer.
func (m *Manager) Pause(ctx context.Context, sessionID, adminID, reason string) error {
	return m.call(ctx, sessionID, actorEvent{kind: evPause, adminID: adminID, reason: reason})
}

// Resume restores the remaining time (or restarts a recovered round).
func (m *Manager) Resume(ctx context.Context, sessionID, adminID, reason string) error {
	return m.call(ctx, sessionID, actorEvent{kind: evResume, adminID: adminID, reason: reason})
}

// Extend adds seconds to the active deadline.
func (m *Manager) Extend(ctx context.Context, sessionID, adminID, reason string, seconds int) error {
	return m.call(ctx, sessionID, actorEvent{kind: evExtend, adminID: adminID, reason: reason, seconds: seconds})
}

// SkipRound closes the active round immediately with auto-submit.
func (m *Manager) SkipRound(ctx context.Context, sessionID, adminID, reason string) error {
	return m.call(ctx, sessionID, actorEvent{kind: evSkip, adminID: adminID, reason: reason})
}

// VoidRound voids a round, live or retroactively. Sessions without a live
// actor (DRAFT/LOBBY, or a completed session after a restart) are handled
// directly against PostgreSQL.
func (m *Manager) VoidRound(ctx context.Context, sessionID, adminID, reason string, round int) error {
	m.mu.Lock()
	a := m.actors[sessionID]
	m.mu.Unlock()
	if a != nil {
		return m.call(ctx, sessionID, actorEvent{kind: evVoidRound, adminID: adminID, reason: reason, round: round})
	}
	state, err := m.SessionState(ctx, sessionID)
	if err != nil {
		return err
	}
	switch state {
	case protocol.SessionComplete:
		return m.deps.Ledger.VoidRoundRetroactive(ctx, sessionID, round, adminID, reason)
	case protocol.SessionDraft, protocol.SessionLobby:
		tag, err := m.deps.DB.Exec(ctx, `UPDATE session_rounds SET voided = TRUE, void_reason = $3
			WHERE session_id = $1::uuid AND round_num = $2 AND NOT voided`, sessionID, round, reason)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return fmt.Errorf("round %d not found or already voided", round)
		}
		return nil
	default:
		return ErrNotLive
	}
}

// VoidSession cancels or reverses a session.
func (m *Manager) VoidSession(ctx context.Context, sessionID, adminID, reason string) error {
	m.mu.Lock()
	a := m.actors[sessionID]
	m.mu.Unlock()
	if a == nil {
		return m.deps.Ledger.VoidSession(ctx, sessionID, adminID, reason)
	}
	return m.call(ctx, sessionID, actorEvent{kind: evVoidSession, adminID: adminID, reason: reason})
}

// NotifyTeamsChanged reloads team statuses after DQ/Un-DQ.
func (m *Manager) NotifyTeamsChanged(sessionID string) {
	m.mu.Lock()
	a := m.actors[sessionID]
	m.mu.Unlock()
	if a != nil {
		a.submit(actorEvent{kind: evTeamsChanged})
	}
}

// Snapshot returns the protocol session_snapshot for one viewer.
func (m *Manager) Snapshot(ctx context.Context, sessionID string, v Viewer) (*protocol.SessionSnapshotData, error) {
	m.mu.Lock()
	a := m.actors[sessionID]
	m.mu.Unlock()
	if a == nil {
		return m.dbSnapshot(ctx, sessionID, v)
	}
	reply := make(chan *protocol.SessionSnapshotData, 1)
	errCh := make(chan error, 1)
	ev := actorEvent{kind: evSnapshot, viewer: v, snapReply: reply, reply: errCh}
	if err := a.send(ctx, ev); err != nil {
		return nil, err
	}
	select {
	case snap := <-reply:
		if snap == nil {
			return nil, ErrNoSession
		}
		return snap, nil
	case err := <-errCh:
		return nil, err
	case <-ctx.Done():
		return nil, ctx.Err()
	case <-a.done:
		return nil, ErrNotLive
	}
}

// Dashboard returns the admin live view.
func (m *Manager) Dashboard(ctx context.Context, sessionID string) (*LiveDashboard, error) {
	m.mu.Lock()
	a := m.actors[sessionID]
	m.mu.Unlock()
	if a == nil {
		return nil, ErrNotLive
	}
	reply := make(chan *LiveDashboard, 1)
	errCh := make(chan error, 1)
	ev := actorEvent{kind: evDashboard, dashReply: reply, reply: errCh}
	if err := a.send(ctx, ev); err != nil {
		return nil, err
	}
	select {
	case d := <-reply:
		return d, nil
	case err := <-errCh:
		return nil, err
	case <-ctx.Done():
		return nil, ctx.Err()
	case <-a.done:
		return nil, ErrNotLive
	}
}

// Command routes one client WS command to the actor.
func (m *Manager) Command(ctx context.Context, cmd ClientCommand) error {
	// /stage and admin tabs also preload the encrypted image and must be able
	// to acknowledge image_ready (the barrier itself only waits for occupied
	// pilots). Every other player command is pilot-only.
	if cmd.Scope != protocol.ScopeTeam && cmd.Type != "image_ready" {
		return fmt.Errorf("only team sockets may pilot")
	}
	sessionID := cmd.SessionID
	if sessionID == "" {
		sessionID = m.LiveSessionID()
	}
	m.mu.Lock()
	a := m.actors[sessionID]
	m.mu.Unlock()
	if a == nil {
		return ErrNotLive
	}
	return m.call(ctx, sessionID, actorEvent{
		kind: evClient, clientKind: cmd.Type, payload: cmd.Payload,
		socketID: cmd.SocketID, clientID: cmd.ClientID, teamID: cmd.TeamID,
		scope: cmd.Scope,
	})
}

// OnConnect informs the actor that a tab connected (seat auto-claim).
func (m *Manager) OnConnect(ctx context.Context, clientID string, scope protocol.Scope, teamID string) {
	sessionID := m.LiveSessionID()
	if sessionID == "" {
		return
	}
	m.mu.Lock()
	a := m.actors[sessionID]
	m.mu.Unlock()
	if a == nil {
		return
	}
	_ = m.call(ctx, sessionID, actorEvent{
		kind: evConnect, clientID: clientID, teamID: teamID, scope: scope,
	})
}

// OnDisconnect informs the actor that a tab disconnected (15 s pilot hold).
func (m *Manager) OnDisconnect(ctx context.Context, clientID string, scope protocol.Scope, teamID string) {
	sessionID := m.LiveSessionID()
	if sessionID == "" {
		return
	}
	m.mu.Lock()
	a := m.actors[sessionID]
	m.mu.Unlock()
	if a == nil {
		return
	}
	_ = m.call(ctx, sessionID, actorEvent{
		kind: evDisconnect, clientID: clientID, teamID: teamID, scope: scope,
	})
}

// RoundCipher returns the ciphertext cached for /media/round.
func (m *Manager) RoundCipher(sessionID string, round int) ([]byte, string, bool) {
	m.cipherMu.RLock()
	defer m.cipherMu.RUnlock()
	c, ok := m.ciphers[cipherKey(sessionID, round)]
	if !ok {
		return nil, "", false
	}
	return c.data, c.mime, true
}

func (m *Manager) putRoundCipher(sessionID string, round int, data []byte, mime string) {
	m.cipherMu.Lock()
	defer m.cipherMu.Unlock()
	m.ciphers[cipherKey(sessionID, round)] = roundCipher{data: data, mime: mime, at: m.deps.Clock.Now()}
}

func (m *Manager) dropRoundCiphers(sessionID string) {
	m.cipherMu.Lock()
	defer m.cipherMu.Unlock()
	for k := range m.ciphers {
		if len(k) > len(sessionID) && k[:len(sessionID)] == sessionID {
			delete(m.ciphers, k)
		}
	}
}

func cipherKey(sessionID string, round int) string {
	return sessionID + "|" + fmt.Sprintf("%d", round)
}

// Sync blocks until every command queued before it has been processed. Used by
// deterministic tests after FakeClock.Advance.
func (m *Manager) Sync(ctx context.Context, sessionID string) error {
	m.mu.Lock()
	a := m.actors[sessionID]
	m.mu.Unlock()
	if a == nil {
		return ErrNotLive
	}
	return m.call(ctx, sessionID, actorEvent{kind: evSync})
}

func (m *Manager) call(ctx context.Context, sessionID string, ev actorEvent) error {
	m.mu.Lock()
	a := m.actors[sessionID]
	m.mu.Unlock()
	if a == nil {
		return ErrNotLive
	}
	reply := make(chan error, 1)
	ev.reply = reply
	if err := a.send(ctx, ev); err != nil {
		return err
	}
	select {
	case err := <-reply:
		return err
	case <-ctx.Done():
		return ctx.Err()
	case <-a.done:
		return ErrNotLive
	}
}

func (m *Manager) install(a *actor) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.actors[a.id] = a
	m.liveID = a.id
}

func (m *Manager) setLive(id string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.liveID = id
}

func (m *Manager) remove(a *actor) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.actors[a.id] == a {
		delete(m.actors, a.id)
	}
	if m.liveID == a.id {
		m.liveID = ""
	}
}

// Close stops every actor (graceful shutdown).
func (m *Manager) Close() {
	m.mu.Lock()
	actors := make([]*actor, 0, len(m.actors))
	for _, a := range m.actors {
		actors = append(actors, a)
	}
	m.mu.Unlock()
	for _, a := range actors {
		a.stop()
	}
}

// --- config loading helpers ---

type roundConfig struct {
	Round      int
	ImageID    string
	DurationS  int
	Multiplier float64
	K          int
	Voided     bool
	VoidReason string
}

type imageRow struct {
	ID         string
	Author     string
	PlaceName  string
	Lat        float64
	Lng        float64
	Year       int
	Wilaya     int
	Region     string
	Difficulty string
	Width      int
	Height     int
	ServedPath string
	ThumbPath  string
	Status     string
}

type teamRow struct {
	ID     string
	Name   string
	Status string
}

type sessionConfig struct {
	ID           string
	Title        string
	State        protocol.SessionState
	Budget       int
	CurrentRound int
	Rounds       []roundConfig
	Images       map[int]imageRow
	Teams        []teamRow
}

func loadSessionConfig(ctx context.Context, db *pgxpool.Pool, sessionID string) (*sessionConfig, error) {
	cfg := &sessionConfig{Images: map[int]imageRow{}}
	err := db.QueryRow(ctx, `SELECT id::text, title, state, ctf_budget, current_round FROM sessions WHERE id = $1::uuid`, sessionID).
		Scan(&cfg.ID, &cfg.Title, &cfg.State, &cfg.Budget, &cfg.CurrentRound)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNoSession
	}
	if err != nil {
		return nil, err
	}
	rows, err := db.Query(ctx, `
		SELECT sr.round_num, sr.image_id::text, sr.duration_s, sr.multiplier, sr.k_mult, sr.voided,
		       COALESCE(sr.void_reason, ''),
		       i.author, i.place_name, i.true_lat, i.true_lng, i.true_year, i.wilaya, i.region, i.difficulty,
		       i.width, i.height, COALESCE(i.served_path, ''), COALESCE(i.thumb_path, ''), i.status
		FROM session_rounds sr
		JOIN images i ON i.id = sr.image_id
		WHERE sr.session_id = $1::uuid
		ORDER BY sr.round_num ASC`, sessionID)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var rc roundConfig
		var img imageRow
		if err := rows.Scan(&rc.Round, &rc.ImageID, &rc.DurationS, &rc.Multiplier, &rc.K, &rc.Voided,
			&rc.VoidReason, &img.Author, &img.PlaceName, &img.Lat, &img.Lng, &img.Year, &img.Wilaya, &img.Region,
			&img.Difficulty, &img.Width, &img.Height, &img.ServedPath, &img.ThumbPath, &img.Status); err != nil {
			rows.Close()
			return nil, err
		}
		img.ID = rc.ImageID
		cfg.Rounds = append(cfg.Rounds, rc)
		cfg.Images[rc.Round] = img
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()

	teamRows, err := db.Query(ctx, `SELECT id, name, status FROM teams ORDER BY id ASC`)
	if err != nil {
		return nil, err
	}
	defer teamRows.Close()
	for teamRows.Next() {
		var t teamRow
		if err := teamRows.Scan(&t.ID, &t.Name, &t.Status); err != nil {
			return nil, err
		}
		cfg.Teams = append(cfg.Teams, t)
	}
	return cfg, teamRows.Err()
}

// base64 helpers shared with the actor and tests.
func b64(b []byte) string { return base64.StdEncoding.EncodeToString(b) }

// noopAudience allows the engine to run headless (unit tests) without a hub.
type noopAudience struct{}

func (noopAudience) Sockets() []SocketRef                 { return nil }
func (noopAudience) Send(string, string, any)             {}
func (noopAudience) SendClient(string, string, any)       {}
func (noopAudience) SendTeam(string, string, string, any) {}
func (noopAudience) Broadcast(string, any)                {}
func (noopAudience) IsClientConnected(string) bool        { return false }
func (noopAudience) ConnectedTeams() map[string]bool      { return nil }
func (noopAudience) TeamTabs(string) []string             { return nil }
