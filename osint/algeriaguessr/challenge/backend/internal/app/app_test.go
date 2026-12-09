package app_test

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"algeriaguessr/internal/app"
	"algeriaguessr/internal/auth"
	"algeriaguessr/internal/core"
	"algeriaguessr/internal/platform"
	"algeriaguessr/internal/protocol"
	"algeriaguessr/internal/testsupport"
)

func TestAppWiringLobbyAndHealth(t *testing.T) {
	pool := testsupport.DB(t)
	dataDir := t.TempDir()
	cfg := core.Config{
		Platform: platform.Config{
			Mode: "local", ListenAddr: ":0", PublicOrigin: "http://localhost:8080",
			AllowedOrigins: []string{"http://localhost:8080"}, DataDir: dataDir,
			DatabaseURL:        testsupport.DefaultTestDSN(),
			ImageSigningSecret: "wiring-secret",
			AdminToken:         "admin", AuthorUploadToken: "author", StageDisplayToken: "stage",
		},
		SessionSecret: "wiring-session",
		FrontendDir:   t.TempDir(),
		DataDir:       dataDir,
		TilesPath:     dataDir + "/tiles/algeria.pmtiles",
		GlyphsDir:     dataDir + "/glyphs",
		DBMaxConns:    5,
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	local := platform.NewLocal(cfg.Platform)
	deps := &core.Deps{
		Config: cfg, DB: pool, Platform: local, Scoreboard: local,
		Auth:   auth.NewManager(cfg.SessionSecret, false, time.Hour),
		Logger: discardLogger(),
	}
	application, err := app.New(ctx, deps)
	if err != nil {
		t.Fatalf("app.New: %v", err)
	}
	defer application.Close()
	router := application.Router()

	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/up", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("/up status = %d", rec.Code)
	}

	// Unauthenticated player helper is rejected.
	rec = httptest.NewRecorder()
	router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/lobby", nil))
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("/api/lobby unauthenticated = %d", rec.Code)
	}

	cookie := issueTeamCookie(t, deps.Auth)
	req := httptest.NewRequest(http.MethodGet, "/api/lobby", nil)
	req.AddCookie(cookie)
	rec = httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("/api/lobby status = %d body=%s", rec.Code, rec.Body.String())
	}
	var lobby protocol.LobbyStateData
	if err := json.Unmarshal(rec.Body.Bytes(), &lobby); err != nil {
		t.Fatal(err)
	}
	if len(lobby.Sessions) != 0 {
		t.Fatalf("lobby sessions = %+v", lobby.Sessions)
	}

	// No published session yet.
	req = httptest.NewRequest(http.MethodGet, "/api/session/current", nil)
	req.AddCookie(cookie)
	rec = httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("/api/session/current status = %d body=%s", rec.Code, rec.Body.String())
	}

	// A published LOBBY session is visible to the player helper and lobby.
	var sessionID string
	if err := pool.QueryRow(ctx, `INSERT INTO sessions (title, state, ctf_budget) VALUES ('Lobby Session','LOBBY',100) RETURNING id::text`).Scan(&sessionID); err != nil {
		t.Fatal(err)
	}
	req = httptest.NewRequest(http.MethodGet, "/api/session/current", nil)
	req.AddCookie(cookie)
	rec = httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("/api/session/current LOBBY status = %d body=%s", rec.Code, rec.Body.String())
	}
	var snap protocol.SessionSnapshotData
	if err := json.Unmarshal(rec.Body.Bytes(), &snap); err != nil {
		t.Fatal(err)
	}
	if snap.State != protocol.SessionLobby || snap.SessionID != sessionID {
		t.Fatalf("LOBBY snapshot = %+v", snap)
	}
	req = httptest.NewRequest(http.MethodGet, "/api/lobby", nil)
	req.AddCookie(cookie)
	rec = httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("/api/lobby after publish = %d", rec.Code)
	}
	var lobby2 protocol.LobbyStateData
	if err := json.Unmarshal(rec.Body.Bytes(), &lobby2); err != nil {
		t.Fatal(err)
	}
	if len(lobby2.Sessions) != 1 || lobby2.Sessions[0].ID != sessionID {
		t.Fatalf("lobby cards = %+v", lobby2.Sessions)
	}

	// The contribution form is public; a malformed body is still rejected.
	rec = httptest.NewRecorder()
	router.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/contribute/images", http.NoBody))
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("contribute malformed body = %d", rec.Code)
	}

	// Listing contributions is public but requires a contributor name.
	rec = httptest.NewRecorder()
	router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/contribute/images", nil))
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("contribute list without author = %d", rec.Code)
	}
	rec = httptest.NewRecorder()
	router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/contribute/images?author=Redha", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("contribute list by author = %d", rec.Code)
	}
}

func issueTeamCookie(t *testing.T, mgr *auth.Manager) *http.Cookie {
	t.Helper()
	rec := httptest.NewRecorder()
	if err := mgr.Issue(rec, auth.Session{Scope: auth.ScopeTeam, TeamID: "team-01", Name: "Team 01"}); err != nil {
		t.Fatal(err)
	}
	return rec.Result().Cookies()[0]
}

func discardLogger() *slog.Logger {
	return slog.New(slog.NewTextHandler(io.Discard, nil))
}
