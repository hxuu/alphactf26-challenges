// Package admin implements the organizer REST surface: session builder, live
// director, verification workbench, anti-cheat queue, replay and scoreboard ops.
package admin

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"time"

	"algeriaguessr/internal/anticheat"
	"algeriaguessr/internal/auth"
	"algeriaguessr/internal/config"
	"algeriaguessr/internal/contribute"
	"algeriaguessr/internal/engine"
	"algeriaguessr/internal/ledger"
	"algeriaguessr/internal/platform"
	"algeriaguessr/internal/protocol"
	"algeriaguessr/internal/realtime"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Server holds the admin dependencies.
type Server struct {
	DB        *pgxpool.Pool
	Auth      *auth.Manager
	Engine    *engine.Manager
	Ledger    *ledger.Ledger
	Outbox    *ledger.Outbox
	Images    *contribute.Service
	Anticheat *anticheat.Evaluator
	Hub       *realtime.Hub
	Platform  platform.AuthProvider
	Logger    *slog.Logger
}

func (s *Server) log() *slog.Logger {
	if s.Logger != nil {
		return s.Logger
	}
	return slog.Default()
}

func (s *Server) identity(r *http.Request) (adminID, adminName string) {
	if sess, err := s.Auth.Read(r); err == nil && sess.Scope == auth.ScopeAdmin {
		name := sess.Name
		if name == "" {
			name = "Admin"
		}
		id := sess.AdminID
		if id == "" {
			id = "admin"
		}
		return id, name
	}
	return "admin", "Admin"
}

func (s *Server) requireReason(w http.ResponseWriter, reason string) bool {
	if strings.TrimSpace(reason) == "" {
		writeErr(w, http.StatusBadRequest, "reason_required", "A non-empty reason is required")
		return false
	}
	return true
}

func (s *Server) audit(ctx context.Context, adminID, action, target, reason string, metadata map[string]any) {
	raw, _ := json.Marshal(metadata)
	if _, err := s.DB.Exec(ctx, `INSERT INTO admin_audit_log (admin_id, action, target, reason, metadata)
		VALUES ($1,$2,$3,$4,$5::jsonb)`, adminID, action, target, reason, string(raw)); err != nil {
		s.log().Warn("admin audit", "err", err, "action", action)
	}
}

func (s *Server) event(ctx context.Context, sessionID, adminID, typ, reason string, meta map[string]any) {
	if meta == nil {
		meta = map[string]any{}
	}
	meta["admin_id"] = adminID
	meta["reason"] = reason
	raw, _ := json.Marshal(meta)
	var sid any
	if sessionID != "" {
		sid = sessionID
	}
	if _, err := s.DB.Exec(ctx, `INSERT INTO events (session_id, type, payload) VALUES ($1, $2, $3::jsonb)`,
		sid, typ, string(raw)); err != nil {
		s.log().Warn("admin event", "err", err, "type", typ)
	}
}

// --- session builder ---

type sessionResponse struct {
	ID           string                 `json:"id"`
	Title        string                 `json:"title"`
	State        string                 `json:"state"`
	CTFBudget    int                    `json:"ctf_budget"`
	CurrentRound int                    `json:"current_round"`
	CreatedAt    time.Time              `json:"created_at"`
	Rounds       []sessionRoundResponse `json:"rounds"`
}

type sessionRoundResponse struct {
	Round      int                    `json:"round"`
	ImageID    string                 `json:"image_id"`
	DurationS  int                    `json:"duration_s"`
	Multiplier float64                `json:"multiplier"`
	Voided     bool                   `json:"voided"`
	Image      *contribute.ReadyImage `json:"image,omitempty"`
}

func (s *Server) ServeListSessions(w http.ResponseWriter, r *http.Request) {
	sessions, err := s.listSessions(r.Context())
	if err != nil {
		s.internal(w, "list sessions", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"sessions": sessions})
}

func (s *Server) listSessions(ctx context.Context) ([]sessionResponse, error) {
	rows, err := s.DB.Query(ctx, `SELECT id::text, title, state, ctf_budget, current_round, created_at
		FROM sessions ORDER BY created_at ASC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]sessionResponse, 0)
	for rows.Next() {
		var sr sessionResponse
		if err := rows.Scan(&sr.ID, &sr.Title, &sr.State, &sr.CTFBudget, &sr.CurrentRound, &sr.CreatedAt); err != nil {
			return nil, err
		}
		rounds, err := s.loadRounds(ctx, sr.ID)
		if err != nil {
			return nil, err
		}
		sr.Rounds = rounds
		out = append(out, sr)
	}
	return out, rows.Err()
}

func (s *Server) loadRounds(ctx context.Context, sessionID string) ([]sessionRoundResponse, error) {
	rows, err := s.DB.Query(ctx, `SELECT sr.round_num, sr.image_id::text, sr.duration_s, sr.multiplier, sr.voided,
		       i.id::text, i.author, i.place_name, i.wilaya, i.region, i.difficulty, i.true_year, i.width, i.height, i.created_at
		FROM session_rounds sr JOIN images i ON i.id = sr.image_id
		WHERE sr.session_id = $1::uuid ORDER BY sr.round_num ASC`, sessionID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]sessionRoundResponse, 0)
	for rows.Next() {
		var rr sessionRoundResponse
		var img contribute.ReadyImage
		if err := rows.Scan(&rr.Round, &rr.ImageID, &rr.DurationS, &rr.Multiplier, &rr.Voided,
			&img.ID, &img.Author, &img.PlaceName, &img.Wilaya, &img.Region, &img.Difficulty, &img.TrueYear,
			&img.Width, &img.Height, &img.CreatedAt); err != nil {
			return nil, err
		}
		rr.Image = &img
		out = append(out, rr)
	}
	return out, rows.Err()
}

type createSessionReq struct {
	Title     string `json:"title"`
	CTFBudget int    `json:"ctf_budget"`
	Reason    string `json:"reason"`
}

func (s *Server) ServeCreateSession(w http.ResponseWriter, r *http.Request) {
	var req createSessionReq
	if !readBody(w, r, &req) {
		return
	}
	if !s.requireReason(w, req.Reason) {
		return
	}
	title := strings.TrimSpace(req.Title)
	if len(title) < 1 || len(title) > 120 {
		writeErr(w, http.StatusBadRequest, "invalid_title", "title must be 1..120 characters")
		return
	}
	if req.CTFBudget < 0 || req.CTFBudget > config.TeamScoreCap {
		writeErr(w, http.StatusBadRequest, "invalid_budget", fmt.Sprintf("ctf_budget must be 0..%d", config.TeamScoreCap))
		return
	}
	var id string
	var createdAt time.Time
	if err := s.DB.QueryRow(r.Context(), `INSERT INTO sessions (title, ctf_budget) VALUES ($1,$2) RETURNING id::text, created_at`,
		title, req.CTFBudget).Scan(&id, &createdAt); err != nil {
		s.internal(w, "create session", err)
		return
	}
	adminID, _ := s.identity(r)
	s.audit(r.Context(), adminID, "session_create", id, req.Reason, map[string]any{"title": title, "ctf_budget": req.CTFBudget})
	s.event(r.Context(), id, adminID, "admin_session_create", req.Reason, map[string]any{"title": title})
	writeJSON(w, http.StatusCreated, map[string]any{"session": sessionResponse{ID: id, Title: title, State: "DRAFT", CTFBudget: req.CTFBudget, CreatedAt: createdAt, Rounds: []sessionRoundResponse{}}})
}

type saveRound struct {
	ImageID    string  `json:"image_id"`
	DurationS  int     `json:"duration_s"`
	Multiplier float64 `json:"multiplier"`
}

type saveSessionReq struct {
	Title     string      `json:"title"`
	CTFBudget int         `json:"ctf_budget"`
	Rounds    []saveRound `json:"rounds"`
	Reason    string      `json:"reason"`
}

func (s *Server) ServeUpdateSession(w http.ResponseWriter, r *http.Request) {
	sessionID := chi.URLParam(r, "id")
	var req saveSessionReq
	if !readBody(w, r, &req) {
		return
	}
	if !s.requireReason(w, req.Reason) {
		return
	}
	title := strings.TrimSpace(req.Title)
	if len(title) < 1 || len(title) > 120 {
		writeErr(w, http.StatusBadRequest, "invalid_title", "title must be 1..120 characters")
		return
	}
	if req.CTFBudget < 0 || req.CTFBudget > config.TeamScoreCap {
		writeErr(w, http.StatusBadRequest, "invalid_budget", "ctf_budget must be 0..500")
		return
	}
	if len(req.Rounds) == 0 {
		writeErr(w, http.StatusBadRequest, "invalid_rounds", "at least one round is required")
		return
	}
	if len(req.Rounds) > 50 {
		writeErr(w, http.StatusBadRequest, "invalid_rounds", "too many rounds")
		return
	}
	seen := map[string]bool{}
	type parsed struct {
		img  string
		dur  int
		k    int
		mult float64
	}
	parsedRounds := make([]parsed, 0, len(req.Rounds))
	for i, rr := range req.Rounds {
		if rr.ImageID == "" {
			writeErr(w, http.StatusBadRequest, "invalid_rounds", fmt.Sprintf("round %d: image_id is required", i+1))
			return
		}
		if seen[rr.ImageID] {
			writeErr(w, http.StatusBadRequest, "duplicate_image", fmt.Sprintf("round %d reuses an image", i+1))
			return
		}
		seen[rr.ImageID] = true
		if rr.DurationS < config.RoundDurationMinS || rr.DurationS > config.RoundDurationMaxS {
			writeErr(w, http.StatusBadRequest, "invalid_duration", fmt.Sprintf("round %d: duration_s must be %d..%d", i+1, config.RoundDurationMinS, config.RoundDurationMaxS))
			return
		}
		k, ok := config.ValidMultiplierK(rr.Multiplier)
		if !ok {
			writeErr(w, http.StatusBadRequest, "invalid_multiplier", fmt.Sprintf("round %d: multiplier must be 1.0, 1.5 or 2.0", i+1))
			return
		}
		var status string
		err := s.DB.QueryRow(r.Context(), `SELECT status FROM images WHERE id = $1::uuid`, rr.ImageID).Scan(&status)
		if errors.Is(err, pgx.ErrNoRows) {
			writeErr(w, http.StatusBadRequest, "invalid_image", fmt.Sprintf("round %d: image not found", i+1))
			return
		}
		if err != nil {
			s.internal(w, "load round image", err)
			return
		}
		if status != "READY" {
			writeErr(w, http.StatusBadRequest, "image_not_ready", fmt.Sprintf("round %d: image is %s, not READY", i+1, status))
			return
		}
		parsedRounds = append(parsedRounds, parsed{img: rr.ImageID, dur: rr.DurationS, k: k, mult: rr.Multiplier})
	}

	tx, err := s.DB.Begin(r.Context())
	if err != nil {
		s.internal(w, "begin", err)
		return
	}
	defer tx.Rollback(r.Context()) //nolint:errcheck
	var state string
	if err := tx.QueryRow(r.Context(), `SELECT state FROM sessions WHERE id = $1::uuid FOR UPDATE`, sessionID).Scan(&state); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			writeErr(w, http.StatusNotFound, "not_found", "Session not found")
			return
		}
		s.internal(w, "lock session", err)
		return
	}
	if state != "DRAFT" {
		writeErr(w, http.StatusConflict, "not_draft", "Only DRAFT sessions can be edited")
		return
	}
	if _, err := tx.Exec(r.Context(), `UPDATE sessions SET title = $2, ctf_budget = $3 WHERE id = $1::uuid`, sessionID, title, req.CTFBudget); err != nil {
		s.internal(w, "update session", err)
		return
	}
	if _, err := tx.Exec(r.Context(), `DELETE FROM session_rounds WHERE session_id = $1::uuid`, sessionID); err != nil {
		s.internal(w, "clear rounds", err)
		return
	}
	for i, rr := range parsedRounds {
		if _, err := tx.Exec(r.Context(), `INSERT INTO session_rounds (session_id, round_num, image_id, duration_s, multiplier, k_mult)
			VALUES ($1::uuid,$2,$3::uuid,$4,$5,$6)`, sessionID, i+1, rr.img, rr.dur, rr.mult, rr.k); err != nil {
			s.internal(w, "insert round", err)
			return
		}
	}
	if err := tx.Commit(r.Context()); err != nil {
		s.internal(w, "commit", err)
		return
	}
	adminID, _ := s.identity(r)
	s.audit(r.Context(), adminID, "session_update", sessionID, req.Reason, map[string]any{"rounds": len(parsedRounds)})
	sessions, err := s.listSessions(r.Context())
	if err == nil {
		for _, sess := range sessions {
			if sess.ID == sessionID {
				writeJSON(w, http.StatusOK, map[string]any{"session": sess})
				return
			}
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// --- live director ---

func (s *Server) ServePublish(w http.ResponseWriter, r *http.Request) {
	sessionID := chi.URLParam(r, "id")
	var req struct {
		Reason string `json:"reason"`
	}
	if !readBody(w, r, &req) || !s.requireReason(w, req.Reason) {
		return
	}
	var state string
	if err := s.DB.QueryRow(r.Context(), `SELECT state FROM sessions WHERE id = $1::uuid`, sessionID).Scan(&state); err != nil {
		writeErr(w, http.StatusNotFound, "not_found", "Session not found")
		return
	}
	if state != "DRAFT" {
		writeErr(w, http.StatusConflict, "not_draft", "Only DRAFT sessions can be published")
		return
	}
	var rounds int
	_ = s.DB.QueryRow(r.Context(), `SELECT COUNT(*) FROM session_rounds WHERE session_id = $1::uuid`, sessionID).Scan(&rounds)
	if rounds == 0 {
		writeErr(w, http.StatusBadRequest, "no_rounds", "Add at least one round before publishing")
		return
	}
	if _, err := s.DB.Exec(r.Context(), `UPDATE sessions SET state = 'LOBBY' WHERE id = $1::uuid AND state = 'DRAFT'`, sessionID); err != nil {
		s.internal(w, "publish", err)
		return
	}
	adminID, _ := s.identity(r)
	s.audit(r.Context(), adminID, "session_publish", sessionID, req.Reason, nil)
	s.event(r.Context(), sessionID, adminID, "admin_session_publish", req.Reason, nil)
	if s.Hub != nil {
		go s.Hub.BroadcastLobby(context.Background())
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "state": "LOBBY"})
}

func (s *Server) ServeStart(w http.ResponseWriter, r *http.Request) {
	sessionID := chi.URLParam(r, "id")
	var req struct {
		Reason string `json:"reason"`
	}
	if !readBody(w, r, &req) || !s.requireReason(w, req.Reason) {
		return
	}
	adminID, _ := s.identity(r)
	if err := s.Engine.StartSession(r.Context(), sessionID, adminID, req.Reason); err != nil {
		s.engineError(w, err)
		return
	}
	s.audit(r.Context(), adminID, "session_start", sessionID, req.Reason, nil)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "state": "COUNTDOWN"})
}

func (s *Server) ServePause(w http.ResponseWriter, r *http.Request) {
	s.director(w, r, "pause", func(ctx context.Context, id, admin, reason string, _ int) error {
		return s.Engine.Pause(ctx, id, admin, reason)
	})
}

func (s *Server) ServeResume(w http.ResponseWriter, r *http.Request) {
	s.director(w, r, "resume", func(ctx context.Context, id, admin, reason string, _ int) error {
		return s.Engine.Resume(ctx, id, admin, reason)
	})
}

func (s *Server) ServeSkip(w http.ResponseWriter, r *http.Request) {
	s.director(w, r, "skip_round", func(ctx context.Context, id, admin, reason string, _ int) error {
		return s.Engine.SkipRound(ctx, id, admin, reason)
	})
}

func (s *Server) ServeExtend(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Seconds int    `json:"seconds"`
		Reason  string `json:"reason"`
	}
	sessionID := chi.URLParam(r, "id")
	if !readBody(w, r, &req) || !s.requireReason(w, req.Reason) {
		return
	}
	if req.Seconds < 1 || req.Seconds > 300 {
		writeErr(w, http.StatusBadRequest, "invalid_seconds", "seconds must be 1..300")
		return
	}
	adminID, _ := s.identity(r)
	if err := s.Engine.Extend(r.Context(), sessionID, adminID, req.Reason, req.Seconds); err != nil {
		s.engineError(w, err)
		return
	}
	s.audit(r.Context(), adminID, "round_extend", sessionID, req.Reason, map[string]any{"seconds": req.Seconds})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) ServeVoidRound(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Round  int    `json:"round"`
		Reason string `json:"reason"`
	}
	sessionID := chi.URLParam(r, "id")
	if !readBody(w, r, &req) || !s.requireReason(w, req.Reason) {
		return
	}
	if req.Round < 1 {
		writeErr(w, http.StatusBadRequest, "invalid_round", "round must be >= 1")
		return
	}
	adminID, _ := s.identity(r)
	if err := s.Engine.VoidRound(r.Context(), sessionID, adminID, req.Reason, req.Round); err != nil {
		s.engineError(w, err)
		return
	}
	s.audit(r.Context(), adminID, "round_void", sessionID, req.Reason, map[string]any{"round": req.Round})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) ServeVoidSession(w http.ResponseWriter, r *http.Request) {
	sessionID := chi.URLParam(r, "id")
	var req struct {
		Reason string `json:"reason"`
	}
	if !readBody(w, r, &req) || !s.requireReason(w, req.Reason) {
		return
	}
	adminID, _ := s.identity(r)
	if err := s.Engine.VoidSession(r.Context(), sessionID, adminID, req.Reason); err != nil {
		if errors.Is(err, ledger.ErrAlreadyVoided) {
			writeErr(w, http.StatusConflict, "already_voided", "Session is already voided")
			return
		}
		s.engineError(w, err)
		return
	}
	s.audit(r.Context(), adminID, "session_void", sessionID, req.Reason, nil)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "state": "VOIDED"})
}

func (s *Server) director(w http.ResponseWriter, r *http.Request, action string, fn func(context.Context, string, string, string, int) error) {
	sessionID := chi.URLParam(r, "id")
	var req struct {
		Reason string `json:"reason"`
	}
	if !readBody(w, r, &req) || !s.requireReason(w, req.Reason) {
		return
	}
	adminID, _ := s.identity(r)
	if err := fn(r.Context(), sessionID, adminID, req.Reason, 0); err != nil {
		s.engineError(w, err)
		return
	}
	s.audit(r.Context(), adminID, action, sessionID, req.Reason, nil)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) ServeLive(w http.ResponseWriter, r *http.Request) {
	live := s.Engine.LiveSessionID()
	if live == "" {
		writeErr(w, http.StatusNotFound, "no_live_session", "No session is live")
		return
	}
	dash, err := s.Engine.Dashboard(r.Context(), live)
	if err != nil {
		s.engineError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, dash)
}

func (s *Server) ServeEvents(w http.ResponseWriter, r *http.Request) {
	sessionID := chi.URLParam(r, "id")
	round := 0
	if v := r.URL.Query().Get("round"); v != "" {
		round, _ = strconv.Atoi(v)
	}
	q := `SELECT id, COALESCE(round_num,0), COALESCE(team_id,''), COALESCE(client_id,''), seq, type, payload,
	             server_ts, COALESCE(client_ts,0)
	      FROM events WHERE session_id = $1::uuid`
	args := []any{sessionID}
	if round > 0 {
		q += ` AND round_num = $2`
		args = append(args, round)
	}
	q += ` ORDER BY seq ASC, id ASC LIMIT 5000`
	rows, err := s.DB.Query(r.Context(), q, args...)
	if err != nil {
		s.internal(w, "events", err)
		return
	}
	defer rows.Close()
	out := make([]map[string]any, 0)
	for rows.Next() {
		var id int64
		var roundNum int
		var teamID, clientID, typ string
		var seq int64
		var payload []byte
		var serverTS time.Time
		var clientTS int64
		if err := rows.Scan(&id, &roundNum, &teamID, &clientID, &seq, &typ, &payload, &serverTS, &clientTS); err != nil {
			s.internal(w, "scan event", err)
			return
		}
		out = append(out, map[string]any{
			"id": id, "round": roundNum, "team_id": teamID, "client_id": clientID,
			"seq": seq, "type": typ, "payload": json.RawMessage(payload),
			"server_ts": serverTS, "client_ts": clientTS,
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{"events": out})
}

// --- teams & scoreboard ---

func (s *Server) ServeAdjustPoints(w http.ResponseWriter, r *http.Request) {
	teamID := chi.URLParam(r, "team_id")
	var req struct {
		Mode   string `json:"mode"`
		Value  int    `json:"value"`
		Reason string `json:"reason"`
	}
	if !readBody(w, r, &req) || !s.requireReason(w, req.Reason) {
		return
	}
	adminID, _ := s.identity(r)
	before, after, err := s.Ledger.Adjust(r.Context(), teamID, req.Mode, req.Value, adminID, req.Reason)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "adjust_failed", err.Error())
		return
	}
	s.audit(r.Context(), adminID, "team_points_"+req.Mode, teamID, req.Reason, map[string]any{
		"before": before, "after": after, "value": req.Value,
	})
	s.broadcastBoard(r.Context(), "")
	writeJSON(w, http.StatusOK, map[string]any{"team_id": teamID, "before": before, "after": after})
}

func (s *Server) ServeDQ(w http.ResponseWriter, r *http.Request) {
	s.setDQ(w, r, true)
}

func (s *Server) ServeUnDQ(w http.ResponseWriter, r *http.Request) {
	s.setDQ(w, r, false)
}

func (s *Server) setDQ(w http.ResponseWriter, r *http.Request, dq bool) {
	teamID := chi.URLParam(r, "team_id")
	var req struct {
		Reason string `json:"reason"`
	}
	if !readBody(w, r, &req) || !s.requireReason(w, req.Reason) {
		return
	}
	adminID, _ := s.identity(r)
	points, err := s.Ledger.SetDQ(r.Context(), teamID, dq, adminID, req.Reason)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "dq_failed", err.Error())
		return
	}
	action := "team_undq"
	if dq {
		action = "team_dq"
	}
	s.audit(r.Context(), adminID, action, teamID, req.Reason, map[string]any{"points_preserved": points})
	if live := s.Engine.LiveSessionID(); live != "" {
		s.Engine.NotifyTeamsChanged(live)
		if dq {
			s.broadcastBoard(r.Context(), live)
		} else {
			s.broadcastBoard(r.Context(), live)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "team_id": teamID, "disqualified": dq})
}

func (s *Server) broadcastBoard(ctx context.Context, sessionID string) {
	if s.Hub == nil {
		return
	}
	board, err := s.Ledger.Leaderboard(ctx, sessionID)
	if err != nil {
		return
	}
	s.Hub.Broadcast("leaderboard", protocol.LeaderboardData{Rows: board})
}

func (s *Server) ServeScoreboard(w http.ResponseWriter, r *http.Request) {
	summary, err := s.Outbox.Summary(r.Context())
	if err != nil {
		s.internal(w, "outbox summary", err)
		return
	}
	recent, err := s.Outbox.Recent(r.Context(), 50)
	if err != nil {
		s.internal(w, "outbox recent", err)
		return
	}
	resp := map[string]any{"outbox": summary, "recent": recent}
	if local, ok := s.Platform.(*platform.Local); ok {
		resp["last_pushes"] = local.Pushes()
	}
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) ServeResync(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Reason string `json:"reason"`
	}
	if !readBody(w, r, &req) || !s.requireReason(w, req.Reason) {
		return
	}
	n, err := s.Ledger.ResyncAll(r.Context())
	if err != nil {
		s.internal(w, "resync", err)
		return
	}
	adminID, _ := s.identity(r)
	s.audit(r.Context(), adminID, "scoreboard_resync", "scoreboard", req.Reason, map[string]any{"teams": n})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "enqueued": n})
}

// --- anti-cheat queue ---

func (s *Server) ServeFlags(w http.ResponseWriter, r *http.Request) {
	status := r.URL.Query().Get("status")
	flags, err := s.Anticheat.ListFlags(r.Context(), status)
	if err != nil {
		s.internal(w, "list flags", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"flags": flags})
}

func (s *Server) ServeResolveFlag(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_id", "Invalid flag id")
		return
	}
	var req struct {
		Status string `json:"status"`
		Note   string `json:"note"`
	}
	if !readBody(w, r, &req) {
		return
	}
	if strings.TrimSpace(req.Note) == "" {
		writeErr(w, http.StatusBadRequest, "note_required", "A note is required to resolve a flag")
		return
	}
	adminID, _ := s.identity(r)
	if err := s.Anticheat.ResolveFlag(r.Context(), id, req.Status, adminID, req.Note); err != nil {
		writeErr(w, http.StatusBadRequest, "resolve_failed", err.Error())
		return
	}
	s.audit(r.Context(), adminID, "flag_resolve", strconv.FormatInt(id, 10), req.Note, map[string]any{"status": req.Status})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// --- helpers ---

func readBody(w http.ResponseWriter, r *http.Request, dst any) bool {
	defer r.Body.Close()
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	dec := json.NewDecoder(r.Body)
	if err := dec.Decode(dst); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid_json", "Invalid JSON body")
		return false
	}
	return true
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func writeErr(w http.ResponseWriter, status int, code, msg string) {
	writeJSON(w, status, map[string]any{"error": code, "message": msg})
}

func (s *Server) internal(w http.ResponseWriter, what string, err error) {
	s.log().Error(what, "err", err)
	writeErr(w, http.StatusInternalServerError, "internal", "Internal error")
}

func (s *Server) engineError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, engine.ErrNotLive):
		writeErr(w, http.StatusConflict, "not_live", "Session is not live")
	case errors.Is(err, engine.ErrNotInLobby):
		writeErr(w, http.StatusConflict, "not_lobby", "Session is not in LOBBY")
	case errors.Is(err, engine.ErrAlreadyLive):
		writeErr(w, http.StatusConflict, "already_live", "Another session is already live")
	case errors.Is(err, engine.ErrInvalidState):
		writeErr(w, http.StatusConflict, "invalid_state", err.Error())
	case errors.Is(err, ledger.ErrAlreadyVoided):
		writeErr(w, http.StatusConflict, "already_voided", "Session is already voided")
	default:
		writeErr(w, http.StatusBadRequest, "engine_error", err.Error())
	}
}
