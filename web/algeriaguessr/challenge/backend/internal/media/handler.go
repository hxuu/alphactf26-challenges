package media

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"strconv"
	"sync"
	"time"

	"algeriaguessr/internal/auth"

	"github.com/jackc/pgx/v5/pgxpool"
)

// RoundCipherProvider exposes the cached AES-GCM ciphertext the session actor
// prepared for (session_id, round). It is implemented by the engine.
type RoundCipherProvider interface {
	RoundCipher(sessionID string, round int) (data []byte, mime string, ok bool)
}

// AnomalyRecorder receives review-only image access anomalies.
type AnomalyRecorder interface {
	RecordImageAccessAnomaly(ctx context.Context, sessionID, teamID, clientID, reason string, detail map[string]any)
}

// Handler serves the signed /media/round and /media/summary endpoints.
type Handler struct {
	Auth      *auth.Manager
	Store     *Store
	Signer    *Signer
	DB        *pgxpool.Pool
	Rounds    RoundCipherProvider
	Anomalies AnomalyRecorder
	Logger    *slog.Logger

	mu   sync.Mutex
	hits map[string][]time.Time
	now  func() time.Time
}

func (h *Handler) logger() *slog.Logger {
	if h.Logger != nil {
		return h.Logger
	}
	return slog.Default()
}

func (h *Handler) clock() time.Time {
	if h.now != nil {
		return h.now()
	}
	return time.Now()
}

type accessDecision struct {
	session auth.Session
	token   SignedToken
	ok      bool
}

// authorize validates the cookie, the signed token and the client binding.
// It never writes a response; callers turn it into a status code.
func (h *Handler) authorize(r *http.Request, rawToken string, wantKind string) (accessDecision, string) {
	tok, err := h.Signer.Verify(rawToken)
	if err != nil {
		if err == ErrTokenExpired {
			return accessDecision{token: tok}, "expired_window"
		}
		return accessDecision{}, "invalid_token"
	}
	dec := accessDecision{token: tok}
	if tok.Kind != wantKind {
		return dec, "wrong_kind"
	}
	sess, err := h.Auth.Read(r)
	if err != nil {
		return dec, "unauthenticated"
	}
	if string(sess.Scope) != tok.Scope {
		return dec, "foreign_scope"
	}
	if sess.Scope == auth.ScopeTeam {
		if sess.TeamID != tok.TeamID {
			return dec, "foreign_team"
		}
	}
	if tok.ClientID != "" {
		if headerClient := r.Header.Get("X-Client-Id"); headerClient != "" && headerClient != tok.ClientID {
			return dec, "foreign_client_id"
		}
	}
	return accessDecision{session: sess, token: tok, ok: true}, ""
}

// ServeRound streams the cached ciphertext for a signed round URL.
func (h *Handler) ServeRound(w http.ResponseWriter, r *http.Request, rawToken string) {
	dec, reason := h.authorize(r, rawToken, TokenKindRound)
	if reason != "" {
		h.noteAnomaly(r, dec.token, reason)
		h.reject(w, reason)
		return
	}
	if h.Rounds == nil {
		http.Error(w, "media unavailable", http.StatusServiceUnavailable)
		return
	}
	data, mime, ok := h.Rounds.RoundCipher(dec.token.SessionID, dec.token.Round)
	if !ok {
		h.reject(w, "round_not_cached")
		return
	}
	if !h.allowRate(dec.token.TeamID, dec.token.ClientID) {
		h.noteAnomaly(r, dec.token, "scraping_rate")
		http.Error(w, "rate limited", http.StatusTooManyRequests)
		return
	}
	if mime == "" {
		mime = "application/octet-stream"
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("X-Image-Mime", mime)
	w.Header().Set("Cache-Control", "private, no-store, max-age=0")
	w.Header().Set("Pragma", "no-cache")
	w.Header().Set("Content-Length", strconv.Itoa(len(data)))
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
	h.logFetch(r, dec.token)
}

// ServeSummary streams a plaintext 480 px JPEG thumbnail.
func (h *Handler) ServeSummary(w http.ResponseWriter, r *http.Request, rawToken string) {
	dec, reason := h.authorize(r, rawToken, TokenKindSummary)
	if reason != "" {
		h.noteAnomaly(r, dec.token, reason)
		h.reject(w, reason)
		return
	}
	if h.DB == nil || h.Store == nil {
		http.Error(w, "media unavailable", http.StatusServiceUnavailable)
		return
	}
	var thumbPath *string
	var status string
	err := h.DB.QueryRow(r.Context(),
		`SELECT thumb_path, status FROM images WHERE id = $1::uuid`, dec.token.ImageID).
		Scan(&thumbPath, &status)
	if err != nil || thumbPath == nil {
		h.reject(w, "image_not_found")
		return
	}
	if status != "READY" && status != "RETIRED" {
		h.reject(w, "image_not_ready")
		return
	}
	data, err := h.Store.ReadFile(*thumbPath)
	if err != nil {
		h.logger().Warn("summary thumb read", "err", err, "image", dec.token.ImageID)
		h.reject(w, "image_not_found")
		return
	}
	w.Header().Set("Content-Type", "image/jpeg")
	w.Header().Set("Cache-Control", "private, no-store, max-age=0")
	w.Header().Set("Pragma", "no-cache")
	w.Header().Set("Content-Length", strconv.Itoa(len(data)))
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
	h.logFetch(r, dec.token)
}

func (h *Handler) logFetch(r *http.Request, tok SignedToken) {
	if h.DB == nil {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	var session, team any
	if tok.SessionID != "" {
		session = tok.SessionID
	}
	if tok.TeamID != "" {
		team = tok.TeamID
	}
	payload, _ := json.Marshal(map[string]any{"kind": tok.Kind, "round": tok.Round, "image_id": tok.ImageID})
	if _, err := h.DB.Exec(ctx, `INSERT INTO events (session_id, team_id, client_id, type, payload)
		VALUES ((SELECT id FROM sessions WHERE id = $1::uuid), $2, $3, 'image_fetch', $4::jsonb)`,
		session, team, tok.ClientID, string(payload)); err != nil {
		h.logger().Warn("log image fetch", "err", err)
	}
}

// allowRate implements a simple per-client sliding window for round fetches.
// 120 fetches/minute is far above legitimate reconnects and marks scraping.
func (h *Handler) allowRate(teamID, clientID string) bool {
	if clientID == "" {
		return true
	}
	now := h.clock()
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.hits == nil {
		h.hits = make(map[string][]time.Time)
	}
	key := teamID + "|" + clientID
	cutoff := now.Add(-time.Minute)
	list := h.hits[key]
	keep := list[:0]
	for _, ts := range list {
		if ts.After(cutoff) {
			keep = append(keep, ts)
		}
	}
	keep = append(keep, now)
	h.hits[key] = keep
	return len(keep) <= 120
}

func (h *Handler) noteAnomaly(r *http.Request, tok SignedToken, reason string) {
	if h.Anomalies == nil || tok.TeamID == "" {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	h.Anomalies.RecordImageAccessAnomaly(ctx, tok.SessionID, tok.TeamID, tok.ClientID, reason, map[string]any{
		"path":      r.URL.Path,
		"remote_ip": r.RemoteAddr,
	})
}

func (h *Handler) reject(w http.ResponseWriter, reason string) {
	status := http.StatusForbidden
	switch reason {
	case "image_not_found", "image_not_ready", "round_not_cached":
		status = http.StatusNotFound
	case "unauthenticated":
		status = http.StatusUnauthorized
	}
	w.Header().Set("Cache-Control", "private, no-store")
	http.Error(w, reason, status)
}
