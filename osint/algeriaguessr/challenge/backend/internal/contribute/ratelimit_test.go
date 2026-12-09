package contribute

import (
	"bytes"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"algeriaguessr/internal/testsupport"
)

func TestUploadRateLimit20PerMinute(t *testing.T) {
	svc, _, _ := newService(t)
	h := NewHandler(svc)
	now := time.Date(2026, 12, 8, 19, 0, 0, 0, time.UTC)
	h.now = func() time.Time { return now }

	makeReq := func() *http.Request {
		var buf bytes.Buffer
		mw := multipart.NewWriter(&buf)
		// Fields are intentionally invalid: the rate limiter runs before parsing.
		_ = mw.WriteField("author", "x")
		_ = mw.Close()
		req := httptest.NewRequest(http.MethodPost, "/api/contribute/images", &buf)
		req.RemoteAddr = "192.0.2.10:4242"
		req.Header.Set("Content-Type", mw.FormDataContentType())
		return req
	}
	for i := 0; i < 20; i++ {
		rec := httptest.NewRecorder()
		h.ServeUpload(rec, makeReq())
		if rec.Code == http.StatusTooManyRequests {
			t.Fatalf("request %d unexpectedly rate limited", i+1)
		}
	}
	rec := httptest.NewRecorder()
	h.ServeUpload(rec, makeReq())
	if rec.Code != http.StatusTooManyRequests {
		t.Fatalf("21st request status = %d, want 429 body=%s", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), "rate_limited") {
		t.Fatalf("body = %s", rec.Body.String())
	}
	// A different IP is unaffected.
	other := makeReq()
	other.RemoteAddr = "192.0.2.11:4242"
	rec = httptest.NewRecorder()
	h.ServeUpload(rec, other)
	if rec.Code == http.StatusTooManyRequests {
		t.Fatal("other IP rate limited")
	}
	// Window slides.
	now = now.Add(61 * time.Second)
	rec = httptest.NewRecorder()
	h.ServeUpload(rec, makeReq())
	if rec.Code == http.StatusTooManyRequests {
		t.Fatal("rate limit did not expire after a minute")
	}

	_ = testsupport.PatternImage(1200, 1200, "rate")
}
