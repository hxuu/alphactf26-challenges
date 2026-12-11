// Package app builds the HTTP surface shared by every mode. Feature packages
// (contribute, media, engine, realtime, admin) are mounted here.
package app

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"algeriaguessr/internal/admin"
	"algeriaguessr/internal/anticheat"
	"algeriaguessr/internal/auth"
	"algeriaguessr/internal/contribute"
	"algeriaguessr/internal/core"
	"algeriaguessr/internal/engine"
	"algeriaguessr/internal/ledger"
	"algeriaguessr/internal/media"
	"algeriaguessr/internal/platform"
	"algeriaguessr/internal/protocol"
	"algeriaguessr/internal/realtime"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
)

type App struct {
	deps   *core.Deps
	router chi.Router
	spa    http.Handler

	store      *media.Store
	signer     *media.Signer
	media      *media.Handler
	engine     *engine.Manager
	hub        *realtime.Hub
	outbox     *ledger.Outbox
	images     *contribute.Service
	imagesHTTP *contribute.Handler
	admin      *admin.Server
}

func New(ctx context.Context, deps *core.Deps) (*App, error) {
	a := &App{deps: deps}

	var store *media.Store
	var err error
	switch deps.Config.MediaBackend {
	case "gcs":
		store, err = media.NewGCSStore(deps.Config.GCSBucket, deps.Config.GCSCredentialsFile, deps.Config.GCSPublicBase)
	default:
		store, err = media.NewStore(deps.Config.DataDir)
	}
	if err != nil {
		return nil, fmt.Errorf("media store: %w", err)
	}
	deps.Logger.Info("media store", "backend", deps.Config.MediaBackend, "bucket", deps.Config.GCSBucket)
	signer, err := media.NewSigner(deps.Config.Platform.ImageSigningSecret)
	if err != nil {
		return nil, fmt.Errorf("media signer: %w", err)
	}
	images := contribute.NewService(deps.DB, store, deps.Logger)
	imagesHTTP := contribute.NewHandler(images)
	board := ledger.New(deps.DB)
	anti := anticheat.New(deps.DB, deps.Logger)
	eng := engine.NewManager(engine.Deps{
		DB: deps.DB, Store: store, Signer: signer, Ledger: board,
		Anticheat: anti, Logger: deps.Logger,
		LocRadiusKm: deps.Config.LocRadiusKm,
	})
	hub := realtime.NewHub(deps.Auth, eng, deps.Logger, deps.Config.Platform.Mode, deps.Config.Platform.AllowedOrigins)
	eng.SetAudience(hub)
	if err := eng.LoadRecovered(ctx); err != nil {
		deps.Logger.Warn("engine recovery", "err", err)
	}
	outbox := ledger.NewOutbox(deps.DB, deps.Scoreboard, deps.Logger)
	go outbox.Run(ctx)

	mediaHandler := &media.Handler{
		Auth: deps.Auth, Store: store, Signer: signer, DB: deps.DB,
		Rounds: eng, Anomalies: anti, Logger: deps.Logger,
	}
	adminServer := &admin.Server{
		DB: deps.DB, Auth: deps.Auth, Engine: eng, Ledger: board, Outbox: outbox,
		Images: images, Anticheat: anti, Hub: hub, Platform: deps.Platform, Logger: deps.Logger,
	}

	a.store = store
	a.signer = signer
	a.media = mediaHandler
	a.engine = eng
	a.hub = hub
	a.outbox = outbox
	a.images = images
	a.imagesHTTP = imagesHTTP
	a.admin = adminServer
	a.spa = &spaHandler{dir: deps.Config.FrontendDir}
	a.router = a.buildRouter()
	return a, nil
}

func (a *App) Router() http.Handler { return a.router }

// Close releases the actor goroutines and WebSocket connections.
func (a *App) Close() {
	if a.hub != nil {
		a.hub.CloseAll()
	}
	if a.engine != nil {
		a.engine.Close()
	}
}

func (a *App) buildRouter() chi.Router {
	r := chi.NewRouter()
	r.Use(middleware.RequestID)
	r.Use(middleware.Recoverer)
	if a.deps.Config.Platform.TrustProxyHops > 0 {
		r.Use(middleware.RealIP)
	}
	r.Use(a.securityHeaders)
	r.Use(a.accessLog)

	r.Get("/up", a.handleUp)
	r.Get("/api/mode", a.handleMode)
	r.Post("/api/auth/team", a.handleTeamLogin)
	r.Post("/api/auth/admin", a.handleAdminLogin)
	r.Post("/api/auth/author", a.handleAuthorLogin)
	r.Post("/api/auth/stage", a.handleStageLogin)
	r.Post("/api/auth/logout", a.handleLogout)
	r.Get("/api/me", a.handleMe)

	if a.deps.Config.Platform.Mode == "local" {
		r.Post("/api/dev/login", a.handleDevLogin)
		r.Group(func(r chi.Router) {
			r.Use(a.requireAdmin)
			r.Get("/api/dev/scoreboard", a.handleDevScoreboard)
			r.Post("/api/dev/scoreboard/fail", a.handleDevScoreboardFail)
			r.Post("/api/dev/scoreboard/reset", a.handleDevScoreboardReset)
		})
	}

	// Player REST helpers.
	r.Group(func(r chi.Router) {
		r.Use(a.requireScope(auth.ScopeTeam, auth.ScopeStage, auth.ScopeAdmin))
		r.Get("/api/lobby", a.handleLobby)
		r.Get("/api/session/current", a.handleCurrentSession)
	})

	// Challenge flag is only available to a team that has settled at least one
	// session. It never appears in snapshots, WS payloads, or pre-reveal data.
	r.Group(func(r chi.Router) {
		r.Use(a.requireScope(auth.ScopeTeam))
		r.Get("/api/flag", a.handleFlag)
	})

	// Public author portal. The contributor's typed name is the identity; the
	// admin review queue remains protected. Upload rate limiting is in the
	// contribute handler.
	r.Post("/api/contribute/images", a.imagesHTTP.ServeUpload)
	r.Get("/api/contribute/images", a.imagesHTTP.ServeList)

	// Raw bytes are author/admin only.
	r.With(a.requireAnyScope(auth.ScopeAuthor, auth.ScopeAdmin)).Get("/api/contribute/images/{id}/raw", a.imagesHTTP.ServeRaw)

	// Admin console.
	r.Group(func(r chi.Router) {
		r.Use(a.requireAdmin)
		r.Get("/api/admin/images", a.admin.ServeImages)
		r.Get("/api/admin/images/{id}", a.admin.ServeImage)
		r.Get("/api/admin/images/{id}/file", a.admin.ServeImageFile)
		r.Post("/api/admin/images/{id}/approve", a.admin.ServeApprove)
		r.Post("/api/admin/images/{id}/reject", a.admin.ServeReject)
		r.Post("/api/admin/images/{id}/retire", a.admin.ServeRetire)
		r.Get("/api/admin/pool", a.admin.ServePool)

		r.Get("/api/admin/sessions", a.admin.ServeListSessions)
		r.Post("/api/admin/sessions", a.admin.ServeCreateSession)
		r.Put("/api/admin/sessions/{id}", a.admin.ServeUpdateSession)
		r.Post("/api/admin/sessions/{id}/publish", a.admin.ServePublish)
		r.Post("/api/admin/sessions/{id}/start", a.admin.ServeStart)
		r.Post("/api/admin/sessions/{id}/pause", a.admin.ServePause)
		r.Post("/api/admin/sessions/{id}/resume", a.admin.ServeResume)
		r.Post("/api/admin/sessions/{id}/extend", a.admin.ServeExtend)
		r.Post("/api/admin/sessions/{id}/skip-round", a.admin.ServeSkip)
		r.Post("/api/admin/sessions/{id}/void-round", a.admin.ServeVoidRound)
		r.Post("/api/admin/sessions/{id}/void", a.admin.ServeVoidSession)
		r.Get("/api/admin/live", a.admin.ServeLive)
		r.Get("/api/admin/sessions/{id}/events", a.admin.ServeEvents)

		r.Post("/api/admin/teams/{team_id}/points", a.admin.ServeAdjustPoints)
		r.Post("/api/admin/teams/{team_id}/dq", a.admin.ServeDQ)
		r.Post("/api/admin/teams/{team_id}/undq", a.admin.ServeUnDQ)

		r.Get("/api/admin/flags", a.admin.ServeFlags)
		r.Post("/api/admin/flags/{id}/resolve", a.admin.ServeResolveFlag)
		r.Get("/api/admin/scoreboard", a.admin.ServeScoreboard)
		r.Post("/api/admin/scoreboard/resync", a.admin.ServeResync)
	})

	// Signed media (the handlers validate their own tokens + cookie binding).
	r.Get("/media/round/{token}", func(w http.ResponseWriter, r *http.Request) {
		a.media.ServeRound(w, r, chi.URLParam(r, "token"))
	})
	r.Get("/media/summary/{token}", func(w http.ResponseWriter, r *http.Request) {
		a.media.ServeSummary(w, r, chi.URLParam(r, "token"))
	})

	r.Get("/ws", a.hub.ServeWS)

	r.Get("/tiles/algeria.pmtiles", a.handleTiles)
	r.Head("/tiles/algeria.pmtiles", a.handleTiles)
	r.Get("/glyphs/*", a.handleGlyph)
	r.Head("/glyphs/*", a.handleGlyph)

	r.NotFound(a.spa.ServeHTTP)
	return r
}

func (a *App) handleLobby(w http.ResponseWriter, r *http.Request) {
	sess, _ := a.deps.Auth.Read(r)
	teamID := ""
	if sess.Scope == auth.ScopeTeam {
		teamID = sess.TeamID
	}
	lobby, err := a.engine.Lobby(r.Context(), teamID)
	if err != nil {
		a.deps.Logger.Error("lobby", "err", err)
		writeError(w, http.StatusInternalServerError, "internal", "Could not load lobby")
		return
	}
	// The REST helper is documented with the global leaderboard; the frozen
	// WS lobby_state payload intentionally carries only the fields in
	// contracts/protocol.go.
	sessionID := ""
	if lobby.ActiveSessionID != nil {
		sessionID = *lobby.ActiveSessionID
	}
	board, err := a.engine.Leaderboard(r.Context(), sessionID)
	if err != nil {
		a.deps.Logger.Warn("lobby leaderboard", "err", err)
		board = []protocol.LeaderboardRow{}
	}
	writeJSON(w, http.StatusOK, struct {
		Sessions        []protocol.SessionCard    `json:"sessions"`
		Leaderboard     []protocol.LeaderboardRow `json:"leaderboard"`
		ActiveSessionID *string                   `json:"active_session_id,omitempty"`
		YourCTFPoints   *int                      `json:"your_ctf_points,omitempty"`
		YourRank        *int                      `json:"your_rank,omitempty"`
	}{
		Sessions: lobby.Sessions, Leaderboard: board,
		ActiveSessionID: lobby.ActiveSessionID,
		YourCTFPoints:   lobby.YourCTFPoints, YourRank: lobby.YourRank,
	})
}

func (a *App) handleFlag(w http.ResponseWriter, r *http.Request) {
	sess, _ := a.deps.Auth.Read(r)
	if sess.Scope != auth.ScopeTeam || sess.TeamID == "" {
		writeError(w, http.StatusUnauthorized, "invalid_session", "Team session required")
		return
	}
	if a.deps.Config.Flag == "" {
		writeError(w, http.StatusNotFound, "flag_unavailable", "Flag is not configured")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()
	var eligible bool
	if err := a.deps.DB.QueryRow(ctx, `
		SELECT EXISTS(
			SELECT 1 FROM points_ledger
			WHERE team_id = $1 AND kind = 'session_score'
		)`, sess.TeamID).Scan(&eligible); err != nil {
		a.deps.Logger.Error("flag eligibility", "err", err, "team", sess.TeamID)
		writeError(w, http.StatusInternalServerError, "internal", "Could not check flag eligibility")
		return
	}
	if !eligible {
		writeError(w, http.StatusForbidden, "flag_locked", "Finish a session to unlock the flag")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"flag": a.deps.Config.Flag})
}

func (a *App) handleCurrentSession(w http.ResponseWriter, r *http.Request) {
	sessionID := a.engine.LiveSessionID()
	if sessionID == "" {
		err := a.deps.DB.QueryRow(r.Context(),
			`SELECT id::text FROM sessions WHERE state <> 'DRAFT' ORDER BY created_at DESC LIMIT 1`).Scan(&sessionID)
		if err != nil {
			writeError(w, http.StatusNotFound, "no_session", "No published session")
			return
		}
	}
	sess, _ := a.deps.Auth.Read(r)
	viewer := engine.Viewer{Scope: protocol.Scope(sess.Scope), TeamID: sess.TeamID, ClientID: r.URL.Query().Get("client_id")}
	snap, err := a.engine.Snapshot(r.Context(), sessionID, viewer)
	if err != nil {
		writeError(w, http.StatusNotFound, "no_session", "Session unavailable")
		return
	}
	writeJSON(w, http.StatusOK, snap)
}

func (a *App) handleUp(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":      true,
		"mode":    a.deps.Config.Platform.Mode,
		"version": "2.0",
		"time":    time.Now().UTC().Format(time.RFC3339),
	})
}

func (a *App) handleMode(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]string{"mode": a.deps.Config.Platform.Mode})
}

type loginReq struct {
	Token string `json:"token"`
}

func (a *App) handleTeamLogin(w http.ResponseWriter, r *http.Request) {
	var req loginReq
	if !readJSON(w, r, &req) {
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
	defer cancel()
	team, err := a.deps.Platform.VerifyTeamToken(ctx, strings.TrimSpace(req.Token))
	if err != nil {
		writeError(w, http.StatusUnauthorized, "invalid_token", "Invalid team token")
		return
	}
	if err := a.upsertTeam(ctx, team); err != nil {
		a.deps.Logger.Error("upsert team", "err", err, "team", team.TeamID)
		writeError(w, http.StatusInternalServerError, "internal", "Could not create team session")
		return
	}
	s := auth.Session{Scope: auth.ScopeTeam, TeamID: team.TeamID, Name: team.Name}
	if err := a.deps.Auth.Issue(w, s); err != nil {
		writeError(w, http.StatusInternalServerError, "internal", "Could not issue session")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"mode":  a.deps.Config.Platform.Mode,
		"scope": "team",
		"team":  map[string]string{"id": team.TeamID, "name": team.Name},
	})
}

func (a *App) upsertTeam(ctx context.Context, team platform.TeamIdentity) error {
	_, err := a.deps.DB.Exec(ctx, `INSERT INTO teams (id, name) VALUES ($1, $2)
		ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name`, team.TeamID, team.Name)
	return err
}

func (a *App) handleAdminLogin(w http.ResponseWriter, r *http.Request) {
	var req loginReq
	if !readJSON(w, r, &req) {
		return
	}
	id, err := a.deps.Platform.VerifyAdminToken(r.Context(), strings.TrimSpace(req.Token))
	if err != nil {
		writeError(w, http.StatusUnauthorized, "invalid_token", "Invalid admin token")
		return
	}
	if err := a.deps.Auth.Issue(w, auth.Session{Scope: auth.ScopeAdmin, AdminID: id.AdminID, Name: id.Name}); err != nil {
		writeError(w, http.StatusInternalServerError, "internal", "Could not issue session")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"mode": a.deps.Config.Platform.Mode, "scope": "admin", "name": id.Name})
}

func (a *App) handleAuthorLogin(w http.ResponseWriter, r *http.Request) {
	var req loginReq
	if !readJSON(w, r, &req) {
		return
	}
	if !a.deps.Platform.VerifyAuthorToken(r.Context(), strings.TrimSpace(req.Token)) {
		writeError(w, http.StatusUnauthorized, "invalid_token", "Invalid author token")
		return
	}
	if err := a.deps.Auth.Issue(w, auth.Session{Scope: auth.ScopeAuthor, Name: "Author"}); err != nil {
		writeError(w, http.StatusInternalServerError, "internal", "Could not issue session")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"mode": a.deps.Config.Platform.Mode, "scope": "author"})
}

func (a *App) handleStageLogin(w http.ResponseWriter, r *http.Request) {
	var req loginReq
	if !readJSON(w, r, &req) {
		return
	}
	if !a.deps.Platform.VerifyStageToken(r.Context(), strings.TrimSpace(req.Token)) {
		writeError(w, http.StatusUnauthorized, "invalid_token", "Invalid stage token")
		return
	}
	if err := a.deps.Auth.Issue(w, auth.Session{Scope: auth.ScopeStage, Name: "Stage"}); err != nil {
		writeError(w, http.StatusInternalServerError, "internal", "Could not issue session")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"mode": a.deps.Config.Platform.Mode, "scope": "stage"})
}

func (a *App) handleLogout(w http.ResponseWriter, r *http.Request) {
	a.deps.Auth.Clear(w)
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (a *App) handleMe(w http.ResponseWriter, r *http.Request) {
	s, err := a.deps.Auth.Read(r)
	if err != nil {
		writeJSON(w, http.StatusOK, map[string]any{
			"authenticated": false,
			"mode":          a.deps.Config.Platform.Mode,
		})
		return
	}
	out := map[string]any{
		"authenticated": true,
		"mode":          a.deps.Config.Platform.Mode,
		"scope":         s.Scope,
	}
	switch s.Scope {
	case auth.ScopeTeam:
		out["team"] = map[string]string{"id": s.TeamID, "name": s.Name}
	case auth.ScopeAdmin:
		out["name"] = s.Name
		out["admin_id"] = s.AdminID
	}
	writeJSON(w, http.StatusOK, out)
}

func (a *App) handleDevLogin(w http.ResponseWriter, r *http.Request) {
	if a.deps.Config.Platform.Mode != "local" {
		writeError(w, http.StatusNotFound, "not_found", "Not available")
		return
	}
	var req struct {
		Role   string `json:"role"`
		TeamID string `json:"team_id"`
	}
	if !readJSON(w, r, &req) {
		return
	}
	switch req.Role {
	case "team":
		local, ok := a.deps.Platform.(*platform.Local)
		if !ok || req.TeamID == "" {
			writeError(w, http.StatusBadRequest, "invalid_request", "team_id is required")
			return
		}
		team, err := local.VerifyTeamToken(r.Context(), "dev-token-"+req.TeamID)
		if err != nil {
			writeError(w, http.StatusBadRequest, "invalid_team", "Unknown dev team")
			return
		}
		if err := a.deps.Auth.Issue(w, auth.Session{Scope: auth.ScopeTeam, TeamID: team.TeamID, Name: team.Name}); err != nil {
			writeError(w, http.StatusInternalServerError, "internal", "Could not issue session")
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"mode": "local", "scope": "team", "team": map[string]string{"id": team.TeamID, "name": team.Name}})
	case "admin":
		_ = a.deps.Auth.Issue(w, auth.Session{Scope: auth.ScopeAdmin, AdminID: "admin", Name: "Local Admin"})
		writeJSON(w, http.StatusOK, map[string]any{"mode": "local", "scope": "admin"})
	case "author":
		_ = a.deps.Auth.Issue(w, auth.Session{Scope: auth.ScopeAuthor, Name: "Author"})
		writeJSON(w, http.StatusOK, map[string]any{"mode": "local", "scope": "author"})
	case "stage":
		_ = a.deps.Auth.Issue(w, auth.Session{Scope: auth.ScopeStage, Name: "Stage"})
		writeJSON(w, http.StatusOK, map[string]any{"mode": "local", "scope": "stage"})
	default:
		writeError(w, http.StatusBadRequest, "invalid_role", "role must be team, admin, author or stage")
	}
}

func (a *App) requireAdmin(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if s, err := a.deps.Auth.Read(r); err == nil && s.Scope == auth.ScopeAdmin {
			next.ServeHTTP(w, r)
			return
		}
		if tok := r.Header.Get("X-Admin-Token"); tok != "" && tok == a.deps.Config.Platform.AdminToken {
			next.ServeHTTP(w, r)
			return
		}
		writeError(w, http.StatusUnauthorized, "unauthorized", "Admin authentication required")
	})
}

func (a *App) requireScope(scopes ...auth.Scope) func(http.Handler) http.Handler {
	allowed := map[auth.Scope]bool{}
	for _, s := range scopes {
		allowed[s] = true
	}
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			s, err := a.deps.Auth.Read(r)
			if err != nil || !allowed[s.Scope] {
				writeError(w, http.StatusUnauthorized, "unauthorized", "Authentication required")
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

func (a *App) requireAnyScope(scopes ...auth.Scope) func(http.Handler) http.Handler {
	mw := a.requireScope(scopes...)
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if s, err := a.deps.Auth.Read(r); err == nil {
				for _, sc := range scopes {
					if s.Scope == sc {
						next.ServeHTTP(w, r)
						return
					}
				}
			}
			if tok := r.Header.Get("X-Admin-Token"); tok != "" && tok == a.deps.Config.Platform.AdminToken {
				next.ServeHTTP(w, r)
				return
			}
			mw(next).ServeHTTP(w, r)
		})
	}
}

func (a *App) handleDevScoreboard(w http.ResponseWriter, r *http.Request) {
	local, ok := a.deps.Platform.(*platform.Local)
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "No local scoreboard sink")
		return
	}
	msg, from, failing := local.FailureState()
	resp := map[string]any{
		"pushes":  local.Pushes(),
		"failing": failing,
	}
	if failing {
		resp["failure_message"] = msg
		resp["failing_since"] = from
	}
	writeJSON(w, http.StatusOK, resp)
}

func (a *App) handleDevScoreboardFail(w http.ResponseWriter, r *http.Request) {
	local, ok := a.deps.Platform.(*platform.Local)
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "No local scoreboard sink")
		return
	}
	var req struct {
		Enabled bool   `json:"enabled"`
		Message string `json:"message"`
	}
	if !readJSON(w, r, &req) {
		return
	}
	if req.Enabled {
		msg := req.Message
		if msg == "" {
			msg = "scoreboard failure injected"
		}
		local.SetFailure(fmt.Errorf("%s", msg))
	} else {
		local.ClearFailure()
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true, "enabled": req.Enabled})
}

func (a *App) handleDevScoreboardReset(w http.ResponseWriter, r *http.Request) {
	local, ok := a.deps.Platform.(*platform.Local)
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "No local scoreboard sink")
		return
	}
	local.ResetPushes()
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (a *App) handleTiles(w http.ResponseWriter, r *http.Request) {
	path := a.deps.Config.TilesPath
	if _, err := os.Stat(path); err != nil {
		writeError(w, http.StatusNotFound, "tiles_missing", "algeria.pmtiles is not installed")
		return
	}
	w.Header().Set("Cache-Control", "public, max-age=3600")
	w.Header().Set("Content-Type", "application/octet-stream")
	http.ServeFile(w, r, path)
}

func (a *App) handleGlyph(w http.ResponseWriter, r *http.Request) {
	rel := strings.TrimPrefix(chi.URLParam(r, "*"), "/")
	if rel == "" {
		writeError(w, http.StatusNotFound, "not_found", "glyph not found")
		return
	}
	clean := filepath.Clean(filepath.FromSlash(rel))
	if clean == "." || strings.HasPrefix(clean, "..") || filepath.IsAbs(clean) {
		writeError(w, http.StatusBadRequest, "invalid_path", "invalid glyph path")
		return
	}
	full := filepath.Join(a.deps.Config.GlyphsDir, clean)
	w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	w.Header().Set("Content-Type", "application/x-protobuf")
	http.ServeFile(w, r, full)
}

func (a *App) securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "same-origin")
		w.Header().Set("X-Frame-Options", "DENY")
		next.ServeHTTP(w, r)
	})
}

func (a *App) accessLog(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		ww := middleware.NewWrapResponseWriter(w, r.ProtoMajor)
		next.ServeHTTP(ww, r)
		if strings.HasPrefix(r.URL.Path, "/assets/") || r.URL.Path == "/up" {
			return
		}
		a.deps.Logger.Info("http",
			"method", r.Method,
			"path", r.URL.Path,
			"status", ww.Status(),
			"bytes", ww.BytesWritten(),
			"ms", time.Since(start).Milliseconds(),
		)
	})
}

func readJSON(w http.ResponseWriter, r *http.Request, dst any) bool {
	defer r.Body.Close()
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(dst); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_json", "Invalid JSON body")
		return false
	}
	return true
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func writeError(w http.ResponseWriter, status int, code, msg string) {
	writeJSON(w, status, map[string]string{"error": code, "message": msg})
}

func LogStartup(log *slog.Logger, cfg core.Config) {
	log.Info("boot", "mode", cfg.Platform.Mode, "listen", cfg.Platform.ListenAddr,
		"public_origin", cfg.Platform.PublicOrigin, "data_dir", cfg.DataDir)
	if cfg.Platform.Mode == "local" {
		log.Warn("PLATFORM_MODE=local: using development tokens and local scoreboard sink")
	}
}
