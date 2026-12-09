package realtime_test

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"algeriaguessr/internal/anticheat"
	"algeriaguessr/internal/auth"
	"algeriaguessr/internal/engine"
	"algeriaguessr/internal/ledger"
	"algeriaguessr/internal/media"
	"algeriaguessr/internal/protocol"
	"algeriaguessr/internal/realtime"
	"algeriaguessr/internal/testsupport"

	"github.com/gorilla/websocket"
)

type wsClient struct {
	name string
	conn *websocket.Conn
	mu   sync.Mutex
	msgs []protocol.Envelope
}

func (c *wsClient) readLoop() {
	for {
		_, raw, err := c.conn.ReadMessage()
		if err != nil {
			return
		}
		var env protocol.Envelope
		if err := json.Unmarshal(raw, &env); err != nil {
			continue
		}
		c.mu.Lock()
		c.msgs = append(c.msgs, env)
		c.mu.Unlock()
	}
}

func (c *wsClient) all() []protocol.Envelope {
	c.mu.Lock()
	defer c.mu.Unlock()
	out := make([]protocol.Envelope, len(c.msgs))
	copy(out, c.msgs)
	return out
}

func (c *wsClient) findType(typ string) (protocol.Envelope, bool) {
	for _, m := range c.all() {
		if m.Type == typ {
			return m, true
		}
	}
	return protocol.Envelope{}, false
}

func (c *wsClient) send(t *testing.T, typ string, data any) {
	t.Helper()
	raw, err := json.Marshal(data)
	if err != nil {
		t.Fatal(err)
	}
	env := protocol.Envelope{V: 2, Type: typ, Ts: time.Now().UnixMilli(), Data: raw}
	if err := c.conn.WriteJSON(env); err != nil {
		t.Fatalf("%s send %s: %v", c.name, typ, err)
	}
}

func waitFor(t *testing.T, what string, cond func() bool) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		if cond() {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("timed out waiting for %s", what)
}

func issueCookie(t *testing.T, mgr *auth.Manager, sess auth.Session) *http.Cookie {
	t.Helper()
	rec := httptest.NewRecorder()
	if err := mgr.Issue(rec, sess); err != nil {
		t.Fatal(err)
	}
	cookies := rec.Result().Cookies()
	if len(cookies) == 0 {
		t.Fatal("no cookie issued")
	}
	return cookies[0]
}

func dialWS(t *testing.T, baseURL, clientID string, cookie *http.Cookie, conns ...*http.Cookie) *websocket.Conn {
	t.Helper()
	dialer := websocket.Dialer{HandshakeTimeout: 5 * time.Second}
	headers := http.Header{}
	headerCookie := cookie.String()
	for _, c := range conns {
		headerCookie += "; " + c.String()
	}
	headers.Set("Cookie", headerCookie)
	wsURL := "ws" + strings.TrimPrefix(baseURL, "http") + "/ws?client_id=" + clientID
	conn, resp, err := dialer.Dial(wsURL, headers)
	if err != nil {
		status := 0
		if resp != nil {
			status = resp.StatusCode
		}
		t.Fatalf("dial ws: %v (status %d)", err, status)
	}
	return conn
}

func TestS20ZeroLeakScannerAndWebCryptoDecrypt(t *testing.T) {
	pool := testsupport.DB(t)
	store, signer := testsupport.NewStore(t)
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	clock := engine.NewFakeClock(time.Now().UTC())
	board := ledger.New(pool)
	anti := anticheat.New(pool, logger)
	authMgr := auth.NewManager("ws-test-secret", false, time.Hour)

	eng := engine.NewManager(engine.Deps{
		DB: pool, Store: store, Signer: signer, Ledger: board,
		Anticheat: anti, Logger: logger, Clock: clock,
	})
	hub := realtime.NewHub(authMgr, eng, logger, "local", nil)
	eng.SetAudience(hub)
	t.Cleanup(func() { hub.CloseAll(); eng.Close() })

	mediaHandler := &media.Handler{Auth: authMgr, Store: store, Signer: signer, DB: pool, Rounds: eng, Logger: logger}
	mux := http.NewServeMux()
	mux.HandleFunc("/ws", hub.ServeWS)
	mux.HandleFunc("/media/round/", func(w http.ResponseWriter, r *http.Request) {
		mediaHandler.ServeRound(w, r, strings.TrimPrefix(r.URL.Path, "/media/round/"))
	})
	srv := httptest.NewServer(mux)
	defer srv.Close()
	hub.AllowedOrigins[srv.URL] = true

	imageID := testsupport.SeedImage(t, pool, store, "Place 1", 36.7538, 3.0588, 1962, 16)
	sessionID := testsupport.InsertSession(t, pool, "Live", "LOBBY", 100,
		[]string{imageID}, []int{90}, []float64{1.0}, []int{2})

	teamCookie := issueCookie(t, authMgr, auth.Session{Scope: auth.ScopeTeam, TeamID: "team-01", Name: "Team 01"})
	stageCookie := issueCookie(t, authMgr, auth.Session{Scope: auth.ScopeStage, Name: "Stage"})
	adminCookie := issueCookie(t, authMgr, auth.Session{Scope: auth.ScopeAdmin, AdminID: "admin", Name: "Admin"})

	teamClient := &wsClient{name: "team", conn: dialWS(t, srv.URL, "client-team-01", teamCookie)}
	stageClient := &wsClient{name: "stage", conn: dialWS(t, srv.URL, "client-stage-01", stageCookie)}
	adminClient := &wsClient{name: "admin", conn: dialWS(t, srv.URL, "client-admin-01", adminCookie)}
	for _, c := range []*wsClient{teamClient, stageClient, adminClient} {
		go c.readLoop()
		defer c.conn.Close()
	}
	for _, c := range []*wsClient{teamClient, stageClient, adminClient} {
		client := c
		waitFor(t, client.name+" hello", func() bool {
			_, ok := client.findType("hello")
			return ok
		})
	}

	if err := eng.StartSession(context.Background(), sessionID, "admin", "test"); err != nil {
		t.Fatal(err)
	}
	waitFor(t, "round_prepare", func() bool {
		_, ok := teamClient.findType("round_prepare")
		return ok
	})
	// Reply image_ready and advance the countdown.
	teamClient.send(t, "image_ready", protocol.ImageReadyReq{SessionID: sessionID, Round: 1})
	clock.Advance(10 * time.Second)
	if err := eng.Sync(context.Background(), sessionID); err != nil {
		t.Fatal(err)
	}
	waitFor(t, "round_go", func() bool {
		_, ok := teamClient.findType("round_go")
		return ok
	})
	waitFor(t, "stage round_go", func() bool {
		_, ok := stageClient.findType("round_go")
		return ok
	})
	waitFor(t, "admin round_go", func() bool {
		_, ok := adminClient.findType("round_go")
		return ok
	})

	// Distinctive guess so any leak is unambiguous.
	secretLat, secretLng, secretYear := 33.4321, 6.5432, 1945
	teamClient.send(t, "pilot_update", protocol.PilotUpdateReq{
		SessionID: sessionID, Round: 1, Lat: &secretLat, Lng: &secretLng, Year: &secretYear,
	})
	teamClient.send(t, "submit", protocol.SubmitReq{
		SessionID: sessionID, Round: 1, Lat: secretLat, Lng: secretLng, Year: secretYear,
		RequestID: "ws-req-1", ClientTs: time.Now().UnixMilli(),
	})
	waitFor(t, "submit_ack", func() bool {
		_, ok := teamClient.findType("submit_ack")
		return ok
	})

	clock.Advance(2 * time.Second)
	if err := eng.Sync(context.Background(), sessionID); err != nil {
		t.Fatal(err)
	}
	waitFor(t, "round_reveal", func() bool {
		for _, c := range []*wsClient{teamClient, stageClient, adminClient} {
			if _, ok := c.findType("round_reveal"); !ok {
				return false
			}
		}
		return true
	})

	// --- scanner ---
	teamMsgs := teamClient.all()
	firstGo, firstReveal := -1, -1
	var key string
	for i, m := range teamMsgs {
		if m.Type == "round_go" && firstGo < 0 {
			firstGo = i
			var data protocol.RoundGoData
			_ = json.Unmarshal(m.Data, &data)
			key = data.DecryptKey
		}
		if m.Type == "round_reveal" && firstReveal < 0 {
			firstReveal = i
		}
	}
	if firstGo < 0 || firstReveal < 0 || key == "" {
		t.Fatalf("missing go/reveal/key: go=%d reveal=%d key=%q", firstGo, firstReveal, key)
	}
	for _, c := range []*wsClient{teamClient, stageClient, adminClient} {
		msgs := c.all()
		for i, m := range msgs {
			raw := string(m.Data)
			if i < firstGoOf(msgs) {
				if strings.Contains(raw, `"decrypt_key"`) || strings.Contains(raw, key) {
					t.Fatalf("%s pre-go frame %s leaked K_r: %s", c.name, m.Type, raw)
				}
			}
			revealIdx := firstIndexOf(msgs, "round_reveal")
			if revealIdx < 0 || i < revealIdx {
				for _, forbidden := range []string{`"true_lat"`, `"true_lng"`, `"true_year"`, `"place_name"`, "Place 1", "33.4321", "6.5432", "1945"} {
					if strings.Contains(raw, forbidden) {
						t.Fatalf("%s frame %s before reveal leaked %q: %s", c.name, m.Type, forbidden, raw)
					}
				}
			}
		}
	}

	// --- encrypted fetch + Go GCM decrypt (browser fixture is validated in media tests) ---
	var prep protocol.RoundPrepareData
	prepMsg, _ := teamClient.findType("round_prepare")
	_ = json.Unmarshal(prepMsg.Data, &prep)
	url := srv.URL + prep.Image.URL
	req, _ := http.NewRequest(http.MethodGet, url, nil)
	req.AddCookie(teamCookie)
	req.Header.Set("X-Client-Id", "client-team-01")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("media status = %d", resp.StatusCode)
	}
	if cc := resp.Header.Get("Cache-Control"); !strings.Contains(cc, "no-store") {
		t.Fatalf("Cache-Control = %q, want no-store", cc)
	}
	ciphertext, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatal(err)
	}
	iv, err := decodeStd(prep.Image.IV)
	if err != nil {
		t.Fatal(err)
	}
	keyBytes, err := decodeStd(key)
	if err != nil {
		t.Fatal(err)
	}
	plain, err := media.Open(keyBytes, iv, ciphertext)
	if err != nil {
		t.Fatalf("Go GCM could not decrypt served ciphertext: %v", err)
	}
	if len(plain) < 2 || plain[0] != 0xFF || plain[1] != 0xD8 {
		t.Fatalf("decrypted bytes are not a JPEG (len=%d)", len(plain))
	}
	// The same URL must not work for a foreign client id.
	req2, _ := http.NewRequest(http.MethodGet, url, nil)
	req2.AddCookie(teamCookie)
	req2.Header.Set("X-Client-Id", "someone-else")
	resp2, err := http.DefaultClient.Do(req2)
	if err != nil {
		t.Fatal(err)
	}
	resp2.Body.Close()
	if resp2.StatusCode != http.StatusForbidden {
		t.Fatalf("foreign client status = %d, want 403", resp2.StatusCode)
	}
}

func firstIndexOf(msgs []protocol.Envelope, typ string) int {
	for i, m := range msgs {
		if m.Type == typ {
			return i
		}
	}
	return -1
}

func firstGoOf(msgs []protocol.Envelope) int {
	idx := firstIndexOf(msgs, "round_go")
	if idx < 0 {
		return len(msgs)
	}
	return idx
}

func decodeStd(s string) ([]byte, error) {
	return base64.StdEncoding.DecodeString(s)
}
