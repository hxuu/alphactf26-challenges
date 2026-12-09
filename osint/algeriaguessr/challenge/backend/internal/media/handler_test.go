package media_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"algeriaguessr/internal/auth"
	"algeriaguessr/internal/media"
	"algeriaguessr/internal/testsupport"
)

type fakeRounds struct {
	data []byte
	ok   bool
}

func (f fakeRounds) RoundCipher(string, int) ([]byte, string, bool) {
	return f.data, "image/jpeg", f.ok
}

type recordingAnomalies struct {
	reasons []string
}

func (r *recordingAnomalies) RecordImageAccessAnomaly(_ context.Context, _, _, _ string, reason string, _ map[string]any) {
	r.reasons = append(r.reasons, reason)
}

func issueCookie(t *testing.T, mgr *auth.Manager, sess auth.Session) *http.Cookie {
	t.Helper()
	rec := httptest.NewRecorder()
	if err := mgr.Issue(rec, sess); err != nil {
		t.Fatal(err)
	}
	return rec.Result().Cookies()[0]
}

func TestSummaryMediaServesPlaintextThumb(t *testing.T) {
	pool := testsupport.DB(t)
	store, signer := testsupport.NewStore(t)
	authMgr := auth.NewManager("media-test", false, time.Hour)
	imageID := testsupport.SeedImage(t, pool, store, "Summary", 36.75, 3.05, 1962, 16)

	h := &media.Handler{Auth: authMgr, Store: store, Signer: signer, DB: pool}
	url, _ := signer.SummaryURL("team", "client-1", "team-01", "00000000-0000-0000-0000-000000000000", imageID)
	cookie := issueCookie(t, authMgr, auth.Session{Scope: auth.ScopeTeam, TeamID: "team-01", Name: "Team 01"})

	req := httptest.NewRequest(http.MethodGet, url, nil)
	req.AddCookie(cookie)
	req.Header.Set("X-Client-Id", "client-1")
	rec := httptest.NewRecorder()
	h.ServeSummary(rec, req, url[len("/media/summary/"):])
	if rec.Code != http.StatusOK {
		t.Fatalf("summary status = %d body=%s", rec.Code, rec.Body.String())
	}
	if ct := rec.Header().Get("Content-Type"); ct != "image/jpeg" {
		t.Fatalf("content type = %q", ct)
	}
	if cc := rec.Header().Get("Cache-Control"); cc == "" || cc == "public" {
		t.Fatalf("cache control = %q", cc)
	}
	body := rec.Body.Bytes()
	if len(body) < 2 || body[0] != 0xFF || body[1] != 0xD8 {
		t.Fatalf("summary is not a JPEG (len=%d)", len(body))
	}

	// Foreign client id is rejected and recorded as an anomaly.
	anomalies := &recordingAnomalies{}
	h.Anomalies = anomalies
	req = httptest.NewRequest(http.MethodGet, url, nil)
	req.AddCookie(cookie)
	req.Header.Set("X-Client-Id", "other-tab")
	rec = httptest.NewRecorder()
	h.ServeSummary(rec, req, url[len("/media/summary/"):])
	if rec.Code != http.StatusForbidden {
		t.Fatalf("foreign client status = %d", rec.Code)
	}
	if len(anomalies.reasons) != 1 || anomalies.reasons[0] != "foreign_client_id" {
		t.Fatalf("anomalies = %v", anomalies.reasons)
	}
}

func TestRoundMediaRequiresMatchingTeamAndNoStore(t *testing.T) {
	store, signer := testsupport.NewStore(t)
	authMgr := auth.NewManager("media-test", false, time.Hour)
	payload := []byte{0x01, 0x02, 0x03}
	h := &media.Handler{Auth: authMgr, Store: store, Signer: signer, Rounds: fakeRounds{data: payload, ok: true}}
	url, _ := signer.RoundURL("team", "client-1", "team-01", "00000000-0000-0000-0000-000000000000", 1, 90)
	token := url[len("/media/round/"):]

	cookie := issueCookie(t, authMgr, auth.Session{Scope: auth.ScopeTeam, TeamID: "team-01", Name: "Team 01"})
	req := httptest.NewRequest(http.MethodGet, url, nil)
	req.AddCookie(cookie)
	req.Header.Set("X-Client-Id", "client-1")
	rec := httptest.NewRecorder()
	h.ServeRound(rec, req, token)
	if rec.Code != http.StatusOK {
		t.Fatalf("round status = %d body=%s", rec.Code, rec.Body.String())
	}
	if rec.Body.Len() != len(payload) {
		t.Fatalf("body len = %d", rec.Body.Len())
	}
	if cc := rec.Header().Get("Cache-Control"); cc != "private, no-store, max-age=0" {
		t.Fatalf("cache control = %q", cc)
	}

	// Wrong team cookie must be rejected.
	otherCookie := issueCookie(t, authMgr, auth.Session{Scope: auth.ScopeTeam, TeamID: "team-02", Name: "Team 02"})
	req = httptest.NewRequest(http.MethodGet, url, nil)
	req.AddCookie(otherCookie)
	req.Header.Set("X-Client-Id", "client-1")
	rec = httptest.NewRecorder()
	h.ServeRound(rec, req, token)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("foreign team status = %d", rec.Code)
	}

	// Missing cache entry -> 404.
	req = httptest.NewRequest(http.MethodGet, url, nil)
	req.AddCookie(cookie)
	req.Header.Set("X-Client-Id", "client-1")
	empty := &media.Handler{Auth: authMgr, Store: store, Signer: signer, Rounds: fakeRounds{ok: false}}
	rec = httptest.NewRecorder()
	empty.ServeRound(rec, req, token)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("missing cipher status = %d", rec.Code)
	}
}
