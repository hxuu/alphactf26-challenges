package admin_test

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"algeriaguessr/internal/admin"
	"algeriaguessr/internal/anticheat"
	"algeriaguessr/internal/auth"
	"algeriaguessr/internal/contribute"
	"algeriaguessr/internal/engine"
	"algeriaguessr/internal/ledger"
	"algeriaguessr/internal/media"
	"algeriaguessr/internal/platform"
	"algeriaguessr/internal/testsupport"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type adminEnv struct {
	Pool    *pgxpool.Pool
	Store   *media.Store
	Signer  *media.Signer
	Engine  *engine.Manager
	Ledger  *ledger.Ledger
	Outbox  *ledger.Outbox
	Images  *contribute.Service
	Anti    *anticheat.Evaluator
	Server  *admin.Server
	Auth    *auth.Manager
	Cookies *http.Cookie
	Clock   *engine.FakeClock
}

func newAdminEnv(t *testing.T) *adminEnv {
	t.Helper()
	pool := testsupport.DB(t)
	store, signer := testsupport.NewStore(t)
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	clock := engine.NewFakeClock(time.Date(2026, 12, 8, 19, 0, 0, 0, time.UTC))
	board := ledger.New(pool)
	anti := anticheat.New(pool, logger)
	local := platform.NewLocal(platform.Config{AdminToken: "a", AuthorUploadToken: "b", StageDisplayToken: "c"})
	outbox := ledger.NewOutbox(pool, local, logger)
	eng := engine.NewManager(engine.Deps{DB: pool, Store: store, Signer: signer, Ledger: board, Anticheat: anti, Logger: logger, Clock: clock})
	mgr := auth.NewManager("admin-test-secret", false, time.Hour)
	images := contribute.NewService(pool, store, logger)
	srv := &admin.Server{
		DB: pool, Auth: mgr, Engine: eng, Ledger: board, Outbox: outbox,
		Images: images, Anticheat: anti, Platform: local, Logger: logger,
	}
	rec := httptest.NewRecorder()
	if err := mgr.Issue(rec, auth.Session{Scope: auth.ScopeAdmin, AdminID: "admin-1", Name: "Reviewer One"}); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { eng.Close() })
	return &adminEnv{
		Pool: pool, Store: store, Signer: signer, Engine: eng, Ledger: board,
		Outbox: outbox, Images: images, Anti: anti, Server: srv, Auth: mgr,
		Cookies: rec.Result().Cookies()[0], Clock: clock,
	}
}

func (e *adminEnv) call(t *testing.T, handler http.HandlerFunc, method, target string, body any, params map[string]string) *httptest.ResponseRecorder {
	t.Helper()
	var buf io.Reader
	if body != nil {
		raw, err := json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
		buf = bytes.NewReader(raw)
	} else {
		buf = bytes.NewReader(nil)
	}
	req := httptest.NewRequest(method, target, buf)
	req.Header.Set("Content-Type", "application/json")
	req.AddCookie(e.Cookies)
	if len(params) > 0 {
		rctx := chi.NewRouteContext()
		for k, v := range params {
			rctx.URLParams.Add(k, v)
		}
		req = req.WithContext(context.WithValue(req.Context(), chi.RouteCtxKey, rctx))
	}
	rec := httptest.NewRecorder()
	handler(rec, req)
	return rec
}

func decode[T any](t *testing.T, rec *httptest.ResponseRecorder) T {
	t.Helper()
	var out T
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatalf("decode %s: %v", rec.Body.String(), err)
	}
	return out
}

func TestSessionBuilderAndDirectorFlow(t *testing.T) {
	env := newAdminEnv(t)
	imageID := testsupport.SeedImage(t, env.Pool, env.Store, "Casbah", 36.7845, 3.0607, 1962, 16)

	// reason required on mutations
	rec := env.call(t, env.Server.ServeCreateSession, http.MethodPost, "/api/admin/sessions",
		map[string]any{"title": "Session 1", "ctf_budget": 150, "reason": ""}, nil)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("missing reason status = %d", rec.Code)
	}
	rec = env.call(t, env.Server.ServeCreateSession, http.MethodPost, "/api/admin/sessions",
		map[string]any{"title": "Session 1", "ctf_budget": 150, "reason": "schedule"}, nil)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create status = %d body=%s", rec.Code, rec.Body.String())
	}
	created := decode[struct {
		Session struct {
			ID string `json:"id"`
		} `json:"session"`
	}](t, rec)
	sessionID := created.Session.ID
	if sessionID == "" {
		t.Fatal("no session id")
	}

	// Invalid duration must be rejected before touching the DB.
	rec = env.call(t, env.Server.ServeUpdateSession, http.MethodPut, "/api/admin/sessions/"+sessionID,
		map[string]any{"title": "Session 1", "ctf_budget": 150, "reason": "edit",
			"rounds": []map[string]any{{"image_id": imageID, "duration_s": 10, "multiplier": 1.0}}},
		map[string]string{"id": sessionID})
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("bad duration status = %d", rec.Code)
	}
	rec = env.call(t, env.Server.ServeUpdateSession, http.MethodPut, "/api/admin/sessions/"+sessionID,
		map[string]any{"title": "Session 1", "ctf_budget": 150, "reason": "edit",
			"rounds": []map[string]any{
				{"image_id": imageID, "duration_s": 90, "multiplier": 1.0},
				{"image_id": imageID, "duration_s": 60, "multiplier": 1.5},
			}},
		map[string]string{"id": sessionID})
	// Duplicate image reuse is rejected.
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("duplicate image status = %d body=%s", rec.Code, rec.Body.String())
	}
	rec = env.call(t, env.Server.ServeUpdateSession, http.MethodPut, "/api/admin/sessions/"+sessionID,
		map[string]any{"title": "Session 1", "ctf_budget": 150, "reason": "edit",
			"rounds": []map[string]any{{"image_id": imageID, "duration_s": 90, "multiplier": 1.0}}},
		map[string]string{"id": sessionID})
	if rec.Code != http.StatusOK {
		t.Fatalf("update status = %d body=%s", rec.Code, rec.Body.String())
	}

	rec = env.call(t, env.Server.ServePublish, http.MethodPost, "/api/admin/sessions/"+sessionID+"/publish",
		map[string]any{"reason": "ready"}, map[string]string{"id": sessionID})
	if rec.Code != http.StatusOK {
		t.Fatalf("publish status = %d body=%s", rec.Code, rec.Body.String())
	}
	var state string
	_ = env.Pool.QueryRow(context.Background(), `SELECT state FROM sessions WHERE id=$1::uuid`, sessionID).Scan(&state)
	if state != "LOBBY" {
		t.Fatalf("state = %s, want LOBBY", state)
	}

	rec = env.call(t, env.Server.ServeStart, http.MethodPost, "/api/admin/sessions/"+sessionID+"/start",
		map[string]any{"reason": "go live"}, map[string]string{"id": sessionID})
	if rec.Code != http.StatusOK {
		t.Fatalf("start status = %d body=%s", rec.Code, rec.Body.String())
	}
	if env.Engine.LiveSessionID() != sessionID {
		t.Fatalf("live session = %q", env.Engine.LiveSessionID())
	}
	rec = env.call(t, env.Server.ServeLive, http.MethodGet, "/api/admin/live", nil, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("live status = %d body=%s", rec.Code, rec.Body.String())
	}
	dash := decode[engine.LiveDashboard](t, rec)
	if dash.State != "COUNTDOWN" || dash.Session.ID != sessionID || len(dash.Teams) != 16 {
		t.Fatalf("live dashboard = %+v", dash)
	}

	rec = env.call(t, env.Server.ServeVoidSession, http.MethodPost, "/api/admin/sessions/"+sessionID+"/void",
		map[string]any{"reason": "cancelled"}, map[string]string{"id": sessionID})
	if rec.Code != http.StatusOK {
		t.Fatalf("void status = %d body=%s", rec.Code, rec.Body.String())
	}
	_ = env.Pool.QueryRow(context.Background(), `SELECT state FROM sessions WHERE id=$1::uuid`, sessionID).Scan(&state)
	if state != "VOIDED" {
		t.Fatalf("state after void = %s", state)
	}
	// Second void is rejected.
	rec = env.call(t, env.Server.ServeVoidSession, http.MethodPost, "/api/admin/sessions/"+sessionID+"/void",
		map[string]any{"reason": "again"}, map[string]string{"id": sessionID})
	if rec.Code != http.StatusConflict {
		t.Fatalf("second void status = %d", rec.Code)
	}

	// Session list includes the configured round.
	rec = env.call(t, env.Server.ServeListSessions, http.MethodGet, "/api/admin/sessions", nil, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("list sessions status = %d", rec.Code)
	}
	sessions := decode[struct {
		Sessions []struct {
			ID     string `json:"id"`
			Rounds []struct {
				Round int `json:"round"`
			} `json:"rounds"`
		} `json:"sessions"`
	}](t, rec)
	if len(sessions.Sessions) != 1 || len(sessions.Sessions[0].Rounds) != 1 {
		t.Fatalf("sessions = %+v", sessions.Sessions)
	}

	// Replay log contains the engine transitions plus admin actions.
	rec = env.call(t, env.Server.ServeEvents, http.MethodGet, "/api/admin/sessions/"+sessionID+"/events", nil,
		map[string]string{"id": sessionID})
	if rec.Code != http.StatusOK {
		t.Fatalf("events status = %d body=%s", rec.Code, rec.Body.String())
	}
	events := decode[struct {
		Events []struct {
			Type string `json:"type"`
		} `json:"events"`
	}](t, rec)
	types := map[string]bool{}
	for _, ev := range events.Events {
		types[ev.Type] = true
	}
	for _, want := range []string{"session_start", "session_countdown", "round_prepare", "session_voided"} {
		if !types[want] {
			t.Fatalf("events missing %q: %v", want, types)
		}
	}

	var audits int
	if err := env.Pool.QueryRow(context.Background(), `SELECT COUNT(*) FROM admin_audit_log WHERE admin_id='admin-1'`).Scan(&audits); err != nil {
		t.Fatal(err)
	}
	if audits < 4 {
		t.Fatalf("admin_audit_log rows = %d, want >= 4", audits)
	}
}

func TestWorkbenchApproveRejectPool(t *testing.T) {
	env := newAdminEnv(t)
	raw := testsupport.EncodeJPEG(t, testsupport.PatternImage(1400, 1200, "admin-workbench"), 85)
	res, verr := env.Images.ValidateAndStore(context.Background(), &contribute.UploadInput{
		Author: "Redha", TrueLat: 36.7538, TrueLng: 3.0588, TrueYear: 1962,
		Wilaya: 250, PlaceName: "Place d'Armes", SourceType: "original_photo",
		EvidenceNotes: "matches the 1962 archive postcard", Difficulty: "medium",
		RightsConfirmed: true, FileName: "place.jpg", Raw: raw,
	})
	if verr != nil {
		t.Fatalf("upload: %+v", verr)
	}

	rec := env.call(t, env.Server.ServeImages, http.MethodGet, "/api/admin/images?status=PENDING_REVIEW", nil, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("list status = %d", rec.Code)
	}
	list := decode[struct {
		Images []contribute.AdminImage `json:"images"`
	}](t, rec)
	if len(list.Images) != 1 || list.Images[0].ID != res.ImageID {
		t.Fatalf("list = %+v", list.Images)
	}

	rec = env.call(t, env.Server.ServeImage, http.MethodGet, "/api/admin/images/"+res.ImageID, nil, map[string]string{"id": res.ImageID})
	if rec.Code != http.StatusOK {
		t.Fatalf("get status = %d", rec.Code)
	}
	detail := decode[struct {
		Image contribute.AdminImage `json:"image"`
	}](t, rec)
	if detail.Image.TrueLat == 0 || detail.Image.Files.Raw == "" {
		t.Fatalf("detail missing truth/files: %+v", detail.Image)
	}

	// Reviewer is the author -> warning flag must be true.
	rec = env.call(t, env.Server.ServeApprove, http.MethodPost, "/api/admin/images/"+res.ImageID+"/approve",
		map[string]any{"admin_name": "Redha", "reason": "verified"}, map[string]string{"id": res.ImageID})
	if rec.Code != http.StatusOK {
		t.Fatalf("approve status = %d body=%s", rec.Code, rec.Body.String())
	}
	approved := decode[struct {
		Image contribute.AdminImage `json:"image"`
	}](t, rec)
	if approved.Image.Status != "READY" || !approved.Image.ReviewerIsAuthor {
		t.Fatalf("approved shape: status=%s reviewer_is_author=%v", approved.Image.Status, approved.Image.ReviewerIsAuthor)
	}

	pool := decode[contribute.Pool](t, env.call(t, env.Server.ServePool, http.MethodGet, "/api/admin/pool", nil, nil))
	if pool.Total != 1 || pool.ByStatus["READY"] != 1 {
		t.Fatalf("pool = %+v", pool)
	}

	// Second contribution: reject requires a note, then retire the READY image.
	raw2 := testsupport.EncodeJPEG(t, testsupport.PatternImage(1400, 1200, "admin-reject"), 85)
	res2, verr := env.Images.ValidateAndStore(context.Background(), &contribute.UploadInput{
		Author: "Sara", TrueLat: 35.6971, TrueLng: -0.6308, TrueYear: 1954,
		Wilaya: 31, PlaceName: "Front de Mer", SourceType: "family_archive",
		EvidenceNotes: "family album caption and street layout", Difficulty: "hard",
		RightsConfirmed: true, FileName: "oran.jpg", Raw: raw2,
	})
	if verr != nil {
		t.Fatalf("second upload: %+v", verr)
	}
	rec = env.call(t, env.Server.ServeReject, http.MethodPost, "/api/admin/images/"+res2.ImageID+"/reject",
		map[string]any{"admin_name": "Reviewer", "note": ""}, map[string]string{"id": res2.ImageID})
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("reject without note status = %d", rec.Code)
	}
	rec = env.call(t, env.Server.ServeReject, http.MethodPost, "/api/admin/images/"+res2.ImageID+"/reject",
		map[string]any{"admin_name": "Reviewer", "note": "wrong location"}, map[string]string{"id": res2.ImageID})
	if rec.Code != http.StatusOK {
		t.Fatalf("reject status = %d", rec.Code)
	}
	rec = env.call(t, env.Server.ServeRetire, http.MethodPost, "/api/admin/images/"+res.ImageID+"/retire",
		map[string]any{"admin_name": "Reviewer", "reason": "duplicate of another photo"}, map[string]string{"id": res.ImageID})
	if rec.Code != http.StatusOK {
		t.Fatalf("retire status = %d body=%s", rec.Code, rec.Body.String())
	}
	pool = decode[contribute.Pool](t, env.call(t, env.Server.ServePool, http.MethodGet, "/api/admin/pool", nil, nil))
	if pool.Total != 0 || pool.ByStatus["RETIRED"] != 1 || pool.ByStatus["REJECTED"] != 1 {
		t.Fatalf("pool after retire/reject = %+v", pool)
	}
}

func TestPointsDQResyncAndFlags(t *testing.T) {
	env := newAdminEnv(t)
	rec := env.call(t, env.Server.ServeAdjustPoints, http.MethodPost, "/api/admin/teams/team-01/points",
		map[string]any{"mode": "set", "value": 50, "reason": "manual"}, map[string]string{"team_id": "team-01"})
	if rec.Code != http.StatusOK {
		t.Fatalf("points status = %d body=%s", rec.Code, rec.Body.String())
	}
	var points int
	if err := env.Pool.QueryRow(context.Background(), `SELECT points FROM teams WHERE id='team-01'`).Scan(&points); err != nil {
		t.Fatal(err)
	}
	if points != 50 {
		t.Fatalf("points = %d, want 50", points)
	}

	rec = env.call(t, env.Server.ServeDQ, http.MethodPost, "/api/admin/teams/team-01/dq",
		map[string]any{"reason": "rules violation"}, map[string]string{"team_id": "team-01"})
	if rec.Code != http.StatusOK {
		t.Fatalf("dq status = %d", rec.Code)
	}
	var status string
	_ = env.Pool.QueryRow(context.Background(), `SELECT status FROM teams WHERE id='team-01'`).Scan(&status)
	if status != "DISQUALIFIED" {
		t.Fatalf("status = %s", status)
	}
	rec = env.call(t, env.Server.ServeUnDQ, http.MethodPost, "/api/admin/teams/team-01/undq",
		map[string]any{"reason": "appeal"}, map[string]string{"team_id": "team-01"})
	if rec.Code != http.StatusOK {
		t.Fatalf("undq status = %d", rec.Code)
	}

	if _, err := env.Pool.Exec(context.Background(), `DELETE FROM scoreboard_push_outbox`); err != nil {
		t.Fatal(err)
	}
	rec = env.call(t, env.Server.ServeResync, http.MethodPost, "/api/admin/scoreboard/resync",
		map[string]any{"reason": "drift"}, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("resync status = %d body=%s", rec.Code, rec.Body.String())
	}
	var enqueued int
	if err := env.Pool.QueryRow(context.Background(), `SELECT COUNT(*) FROM scoreboard_push_outbox`).Scan(&enqueued); err != nil {
		t.Fatal(err)
	}
	if enqueued != 16 {
		t.Fatalf("outbox rows = %d, want 16", enqueued)
	}
	scoreboard := decode[struct {
		Outbox ledger.Summary `json:"outbox"`
	}](t, env.call(t, env.Server.ServeScoreboard, http.MethodGet, "/api/admin/scoreboard", nil, nil))
	if scoreboard.Outbox.Pending != 16 {
		t.Fatalf("scoreboard summary = %+v", scoreboard.Outbox)
	}

	// Anti-cheat queue.
	if _, err := env.Pool.Exec(context.Background(), `INSERT INTO anti_cheat_flags (team_id, flag_type, evidence)
		VALUES ('team-02','suspiciously_fast','{"submit_after_ms":1200}'::jsonb)`); err != nil {
		t.Fatal(err)
	}
	flags := decode[struct {
		Flags []anticheat.Flag `json:"flags"`
	}](t, env.call(t, env.Server.ServeFlags, http.MethodGet, "/api/admin/flags?status=OPEN", nil, nil))
	if len(flags.Flags) != 1 {
		t.Fatalf("flags = %+v", flags.Flags)
	}
	flagID := flags.Flags[0].ID
	rec = env.call(t, env.Server.ServeResolveFlag, http.MethodPost, "/api/admin/flags/1/resolve",
		map[string]any{"status": "DISMISSED", "note": "reviewed"}, map[string]string{"id": jsonID(flagID)})
	if rec.Code != http.StatusOK {
		t.Fatalf("resolve flag status = %d body=%s", rec.Code, rec.Body.String())
	}
	rec = env.call(t, env.Server.ServeResolveFlag, http.MethodPost, "/api/admin/flags/1/resolve",
		map[string]any{"status": "DISMISSED", "note": "again"}, map[string]string{"id": jsonID(flagID)})
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("second resolve status = %d", rec.Code)
	}
}

func jsonID(v int64) string {
	raw, _ := json.Marshal(v)
	return string(raw)
}
