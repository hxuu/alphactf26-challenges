// Package realtime implements the plain Go WebSocket hub: cookie auth, Origin
// validation, per-socket bounded outbound queues, heartbeats and the strict
// team/stage/admin audience routing the fairness rules require.
package realtime

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"algeriaguessr/internal/auth"
	"algeriaguessr/internal/config"
	"algeriaguessr/internal/engine"
	"algeriaguessr/internal/protocol"

	"github.com/gorilla/websocket"
)

var clientIDPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{8,72}$`)

// Hub is the global socket registry and engine.Audience implementation.
type Hub struct {
	Auth           *auth.Manager
	Engine         *engine.Manager
	Logger         *slog.Logger
	Mode           string
	AllowedOrigins map[string]bool
	clock          func() time.Time

	upgrader websocket.Upgrader

	mu       sync.RWMutex
	sockets  map[string]*Socket
	byClient map[string]map[*Socket]struct{}
	byTeam   map[string]map[*Socket]struct{}
}

// Socket is one authenticated browser tab.
type Socket struct {
	id        string
	conn      *websocket.Conn
	scope     protocol.Scope
	teamID    string
	teamName  string
	clientID  string
	ip        string
	userAgent string

	hub *Hub

	out  chan outbound
	done chan struct{}
	once sync.Once

	seq      atomic.Int64
	lastPong atomic.Int64

	roleMu sync.RWMutex
	role   protocol.Role
}

type outbound struct {
	typ  string
	data any
	raw  json.RawMessage
}

// NewHub wires the registry.
func NewHub(a *auth.Manager, eng *engine.Manager, logger *slog.Logger, mode string, allowed []string) *Hub {
	if logger == nil {
		logger = slog.Default()
	}
	origins := make(map[string]bool, len(allowed))
	for _, o := range allowed {
		origins[o] = true
	}
	h := &Hub{
		Auth: a, Engine: eng, Logger: logger, Mode: mode,
		AllowedOrigins: origins,
		clock:          time.Now,
		sockets:        map[string]*Socket{},
		byClient:       map[string]map[*Socket]struct{}{},
		byTeam:         map[string]map[*Socket]struct{}{},
	}
	h.upgrader = websocket.Upgrader{
		ReadBufferSize:  4096,
		WriteBufferSize: 4096,
		CheckOrigin:     func(*http.Request) bool { return true }, // validated in ServeWS
	}
	return h
}

// SetClock overrides time (tests).
func (h *Hub) SetClock(f func() time.Time) { h.clock = f }

// ServeWS upgrades GET /ws.
func (h *Hub) ServeWS(w http.ResponseWriter, r *http.Request) {
	origin := r.Header.Get("Origin")
	if origin != "" && !h.AllowedOrigins[origin] {
		http.Error(w, "origin not allowed", http.StatusForbidden)
		return
	}
	sess, err := h.Auth.Read(r)
	if err != nil {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	var scope protocol.Scope
	switch sess.Scope {
	case auth.ScopeTeam:
		scope = protocol.ScopeTeam
	case auth.ScopeStage:
		scope = protocol.ScopeStage
	case auth.ScopeAdmin:
		scope = protocol.ScopeAdmin
	default:
		http.Error(w, "forbidden scope", http.StatusForbidden)
		return
	}
	clientID := r.URL.Query().Get("client_id")
	if !clientIDPattern.MatchString(clientID) {
		http.Error(w, "client_id is required", http.StatusBadRequest)
		return
	}

	conn, err := h.upgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	teamID := ""
	teamName := ""
	role := protocol.RoleWatcher
	if scope == protocol.ScopeTeam {
		teamID = sess.TeamID
		teamName = sess.Name
	} else if scope == protocol.ScopeStage {
		role = protocol.RoleStage
	} else {
		role = protocol.RoleAdmin
	}
	s := &Socket{
		id:        newSocketID(),
		conn:      conn,
		scope:     scope,
		teamID:    teamID,
		teamName:  teamName,
		clientID:  clientID,
		ip:        clientIP(r.RemoteAddr),
		userAgent: r.UserAgent(),
		hub:       h,
		out:       make(chan outbound, 64),
		done:      make(chan struct{}),
	}
	s.role = role
	s.lastPong.Store(h.clock().UnixMilli())

	h.register(s)
	h.logWSEvent(s, "ws_connect")
	s.enqueue(outbound{typ: "hello", data: protocol.HelloData{
		ServerTime:      h.clock().UnixMilli(),
		ProtocolVersion: config.ProtocolVersion,
		Mode:            h.Mode,
		ClientID:        clientID,
		Scope:           scope,
		Team:            h.teamRef(r.Context(), teamID, teamName),
		Role:            role,
	}})

	if lobby, err := h.Engine.Lobby(r.Context(), teamID); err == nil {
		s.enqueue(outbound{typ: "lobby_state", data: lobby})
	}

	// Seat auto-claim must happen before the snapshot so role/seat are current.
	h.Engine.OnConnect(r.Context(), clientID, scope, teamID)

	if live := h.Engine.LiveSessionID(); live != "" {
		snap, err := h.Engine.Snapshot(r.Context(), live, engine.Viewer{
			SocketID: s.id, Scope: scope, TeamID: teamID, ClientID: clientID,
		})
		if err == nil && snap != nil {
			if snap.Role != role {
				s.roleMu.Lock()
				s.role = snap.Role
				s.roleMu.Unlock()
			}
			s.enqueue(outbound{typ: "session_snapshot", data: snap})
		}
	}

	go s.writeLoop()
	h.readLoop(s)
}

func (h *Hub) teamRef(ctx context.Context, teamID, name string) *protocol.TeamRef {
	if teamID == "" {
		return nil
	}
	status := protocol.TeamActive
	var dbStatus string
	_ = h.Engine.DB().QueryRow(ctx, `SELECT status FROM teams WHERE id = $1`, teamID).Scan(&dbStatus)
	if dbStatus == "DISQUALIFIED" {
		status = protocol.TeamDisqualified
	}
	return &protocol.TeamRef{ID: teamID, Name: name, Status: status}
}

func (h *Hub) register(s *Socket) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.sockets[s.id] = s
	if s.clientID != "" {
		if h.byClient[s.clientID] == nil {
			h.byClient[s.clientID] = map[*Socket]struct{}{}
		}
		h.byClient[s.clientID][s] = struct{}{}
	}
	if s.teamID != "" {
		if h.byTeam[s.teamID] == nil {
			h.byTeam[s.teamID] = map[*Socket]struct{}{}
		}
		h.byTeam[s.teamID][s] = struct{}{}
	}
}

func (h *Hub) unregister(s *Socket) {
	h.mu.Lock()
	if h.sockets[s.id] == s {
		delete(h.sockets, s.id)
	}
	if set := h.byClient[s.clientID]; set != nil {
		delete(set, s)
		if len(set) == 0 {
			delete(h.byClient, s.clientID)
		}
	}
	if set := h.byTeam[s.teamID]; set != nil {
		delete(set, s)
		if len(set) == 0 {
			delete(h.byTeam, s.teamID)
		}
	}
	h.mu.Unlock()
	s.close()
	h.logWSEvent(s, "ws_disconnect")
	h.Engine.OnDisconnect(context.Background(), s.clientID, s.scope, s.teamID)
}

func (h *Hub) logWSEvent(s *Socket, typ string) {
	var live any
	if id := h.Engine.LiveSessionID(); id != "" {
		live = id
	}
	var team any
	if s.teamID != "" {
		team = s.teamID
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	_, err := h.Engine.DB().Exec(ctx, `INSERT INTO events (session_id, team_id, client_id, type, payload, ip, user_agent)
		VALUES ($1, $2, $3, $4, '{}'::jsonb, NULLIF($5,'')::inet, $6)`,
		live, team, s.clientID, typ, s.ip, s.userAgent)
	if err != nil {
		h.Logger.Warn("log ws event", "err", err, "type", typ)
	}
}

func clientIP(remoteAddr string) string {
	host := remoteAddr
	if i := strings.LastIndex(host, ":"); i > 0 && !strings.Contains(host[i:], "]") {
		host = host[:i]
	}
	host = strings.TrimPrefix(strings.TrimSuffix(host, "]"), "[")
	return host
}

func (h *Hub) readLoop(s *Socket) {
	defer h.unregister(s)
	s.conn.SetReadLimit(1 << 20)
	s.conn.SetPongHandler(func(string) error {
		s.lastPong.Store(h.clock().UnixMilli())
		return nil
	})
	for {
		_, raw, err := s.conn.ReadMessage()
		if err != nil {
			return
		}
		s.lastPong.Store(h.clock().UnixMilli())
		var env protocol.Envelope
		if err := json.Unmarshal(raw, &env); err != nil {
			s.enqueue(outbound{typ: "error", data: protocol.ErrorData{Code: "invalid_json", Message: "Malformed envelope"}})
			continue
		}
		switch env.Type {
		case "ping":
			var req protocol.PingReq
			if err := json.Unmarshal(env.Data, &req); err != nil {
				req.ClientSend = 0
			}
			s.enqueue(outbound{typ: "pong", data: protocol.PongData{
				ClientSend: req.ClientSend, ServerTime: h.clock().UnixMilli(),
			}})
			continue
		case "image_ready", "pilot_update", "submit", "claim_pilot", "hand_off_pilot":
			ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
			err := h.Engine.Command(ctx, engine.ClientCommand{
				SessionID: sessionIDFrom(env.Data),
				SocketID:  s.id,
				ClientID:  s.clientID,
				TeamID:    s.teamID,
				Scope:     s.scope,
				Type:      env.Type,
				Payload:   env.Data,
			})
			cancel()
			if err != nil {
				code := "engine_error"
				if errors.Is(err, engine.ErrNotLive) {
					code = "not_live"
				}
				s.enqueue(outbound{typ: "error", data: protocol.ErrorData{Code: code, Message: err.Error()}})
			}
			continue
		default:
			s.enqueue(outbound{typ: "error", data: protocol.ErrorData{
				Code: "unknown_type", Message: "Unknown message type: " + env.Type,
			}})
		}
	}
}

func sessionIDFrom(raw json.RawMessage) string {
	var probe struct {
		SessionID string `json:"session_id"`
	}
	_ = json.Unmarshal(raw, &probe)
	return probe.SessionID
}

func (s *Socket) writeLoop() {
	ping := time.NewTicker(config.WSHeartbeatInterval)
	defer ping.Stop()
	for {
		select {
		case <-s.done:
			return
		case msg := <-s.out:
			if err := s.write(msg); err != nil {
				s.close()
				return
			}
		case <-ping.C:
			last := time.UnixMilli(s.lastPong.Load())
			if s.hub.clock().Sub(last) > config.WSDeadPeerTimeout {
				s.hub.Logger.Info("ws dead peer", "client", s.clientID, "scope", s.scope)
				s.close()
				return
			}
			_ = s.conn.SetWriteDeadline(time.Now().Add(10 * time.Second))
			if err := s.conn.WriteControl(websocket.PingMessage, nil, time.Now().Add(5*time.Second)); err != nil {
				s.close()
				return
			}
		}
	}
}

func (s *Socket) write(msg outbound) error {
	var raw json.RawMessage
	if msg.raw != nil {
		raw = msg.raw
	} else {
		b, err := json.Marshal(msg.data)
		if err != nil {
			return err
		}
		raw = b
	}
	env := protocol.Envelope{
		V: config.ProtocolVersion, Type: msg.typ, Seq: s.seq.Add(1),
		Ts: s.hub.clock().UnixMilli(), Data: raw,
	}
	_ = s.conn.SetWriteDeadline(time.Now().Add(10 * time.Second))
	return s.conn.WriteJSON(env)
}

func (s *Socket) enqueue(msg outbound) {
	select {
	case <-s.done:
		return
	default:
	}
	select {
	case s.out <- msg:
	default:
		// A slow reader must never block the actor; drop the tab.
		s.hub.Logger.Warn("ws outbound overflow, closing socket", "client", s.clientID)
		s.close()
	}
}

func (s *Socket) close() {
	s.once.Do(func() {
		close(s.done)
		_ = s.conn.Close()
	})
}

func (s *Socket) roleValue() protocol.Role {
	s.roleMu.RLock()
	defer s.roleMu.RUnlock()
	return s.role
}

// --- engine.Audience ---

func (h *Hub) Sockets() []engine.SocketRef {
	h.mu.RLock()
	defer h.mu.RUnlock()
	out := make([]engine.SocketRef, 0, len(h.sockets))
	for _, s := range h.sockets {
		out = append(out, engine.SocketRef{
			ID: s.id, Scope: s.scope, TeamID: s.teamID, ClientID: s.clientID,
		})
	}
	return out
}

func (h *Hub) Send(socketID, msgType string, data any) {
	h.mu.RLock()
	s := h.sockets[socketID]
	h.mu.RUnlock()
	if s != nil {
		s.enqueue(outbound{typ: msgType, data: data})
	}
}

func (h *Hub) SendClient(clientID, msgType string, data any) {
	h.mu.RLock()
	set := h.byClient[clientID]
	targets := make([]*Socket, 0, len(set))
	for s := range set {
		targets = append(targets, s)
	}
	h.mu.RUnlock()
	for _, s := range targets {
		s.enqueue(outbound{typ: msgType, data: data})
	}
}

func (h *Hub) SendTeam(teamID, exceptClientID, msgType string, data any) {
	h.mu.RLock()
	set := h.byTeam[teamID]
	targets := make([]*Socket, 0, len(set))
	for s := range set {
		if exceptClientID != "" && s.clientID == exceptClientID {
			continue
		}
		targets = append(targets, s)
	}
	h.mu.RUnlock()
	for _, s := range targets {
		s.enqueue(outbound{typ: msgType, data: data})
	}
}

func (h *Hub) Broadcast(msgType string, data any) {
	h.mu.RLock()
	targets := make([]*Socket, 0, len(h.sockets))
	for _, s := range h.sockets {
		targets = append(targets, s)
	}
	h.mu.RUnlock()
	for _, s := range targets {
		s.enqueue(outbound{typ: msgType, data: data})
	}
}

func (h *Hub) IsClientConnected(clientID string) bool {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return len(h.byClient[clientID]) > 0
}

func (h *Hub) ConnectedTeams() map[string]bool {
	h.mu.RLock()
	defer h.mu.RUnlock()
	out := make(map[string]bool, len(h.byTeam))
	for teamID := range h.byTeam {
		out[teamID] = true
	}
	return out
}

func (h *Hub) TeamTabs(teamID string) []string {
	h.mu.RLock()
	defer h.mu.RUnlock()
	set := h.byTeam[teamID]
	out := make([]string, 0, len(set))
	for s := range set {
		out = append(out, s.clientID)
	}
	return out
}

// ConnectedCount is exposed for tests and the admin load view.
func (h *Hub) ConnectedCount() int {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return len(h.sockets)
}

// BroadcastLobby pushes a per-team lobby_state (points/rank differ by team).
func (h *Hub) BroadcastLobby(ctx context.Context) {
	h.mu.RLock()
	targets := make([]*Socket, 0, len(h.sockets))
	for _, s := range h.sockets {
		targets = append(targets, s)
	}
	h.mu.RUnlock()
	for _, s := range targets {
		if lobby, err := h.Engine.Lobby(ctx, s.teamID); err == nil {
			s.enqueue(outbound{typ: "lobby_state", data: lobby})
		}
	}
}

// CloseAll shuts every socket down (graceful shutdown).
func (h *Hub) CloseAll() {
	h.mu.Lock()
	sockets := make([]*Socket, 0, len(h.sockets))
	for _, s := range h.sockets {
		sockets = append(sockets, s)
	}
	h.mu.Unlock()
	for _, s := range sockets {
		s.close()
	}
}

func newSocketID() string {
	return time.Now().Format("20060102150405.000000000") + "-" + randomSuffix()
}

func randomSuffix() string {
	const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789"
	var b [8]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "socket"
	}
	for i := range b {
		b[i] = alphabet[int(b[i])%len(alphabet)]
	}
	return string(b[:])
}
