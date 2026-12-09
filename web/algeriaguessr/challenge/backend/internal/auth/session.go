// Package auth issues and verifies the signed, HttpOnly browser session
// cookie used by the player, author, stage and admin surfaces.
package auth

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"
)

const CookieName = "ag_session"

type Scope string

const (
	ScopeTeam   Scope = "team"
	ScopeAuthor Scope = "author"
	ScopeStage  Scope = "stage"
	ScopeAdmin  Scope = "admin"
)

type Session struct {
	Scope   Scope  `json:"s"`
	TeamID  string `json:"t,omitempty"`
	Name    string `json:"n,omitempty"`
	AdminID string `json:"a,omitempty"`
	Expires int64  `json:"e"`
}

var ErrNoSession = errors.New("no session")

type Manager struct {
	secret []byte
	secure bool
	ttl    time.Duration
}

func NewManager(secret string, secure bool, ttl time.Duration) *Manager {
	if ttl <= 0 {
		ttl = 12 * time.Hour
	}
	return &Manager{secret: []byte(secret), secure: secure, ttl: ttl}
}

func (m *Manager) Issue(w http.ResponseWriter, s Session) error {
	if s.Expires == 0 {
		s.Expires = time.Now().Add(m.ttl).Unix()
	}
	payload, err := json.Marshal(s)
	if err != nil {
		return err
	}
	body := base64.RawURLEncoding.EncodeToString(payload)
	sig := m.sign(body)
	http.SetCookie(w, &http.Cookie{
		Name:     CookieName,
		Value:    body + "." + sig,
		Path:     "/",
		HttpOnly: true,
		Secure:   m.secure,
		SameSite: http.SameSiteLaxMode,
		MaxAge:   int(m.ttl.Seconds()),
	})
	return nil
}

func (m *Manager) Clear(w http.ResponseWriter) {
	http.SetCookie(w, &http.Cookie{
		Name:     CookieName,
		Value:    "",
		Path:     "/",
		HttpOnly: true,
		Secure:   m.secure,
		SameSite: http.SameSiteLaxMode,
		MaxAge:   -1,
	})
}

func (m *Manager) Read(r *http.Request) (Session, error) {
	c, err := r.Cookie(CookieName)
	if err != nil || c.Value == "" {
		return Session{}, ErrNoSession
	}
	body, sig, ok := strings.Cut(c.Value, ".")
	if !ok {
		return Session{}, ErrNoSession
	}
	if !hmac.Equal([]byte(sig), []byte(m.sign(body))) {
		return Session{}, ErrNoSession
	}
	raw, err := base64.RawURLEncoding.DecodeString(body)
	if err != nil {
		return Session{}, ErrNoSession
	}
	var s Session
	if err := json.Unmarshal(raw, &s); err != nil {
		return Session{}, ErrNoSession
	}
	if s.Expires != 0 && time.Now().Unix() > s.Expires {
		return Session{}, ErrNoSession
	}
	return s, nil
}

func (m *Manager) Require(scope Scope, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		s, err := m.Read(r)
		if err != nil || s.Scope != scope {
			writeUnauthorized(w)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (m *Manager) sign(body string) string {
	h := hmac.New(sha256.New, m.secret)
	h.Write([]byte(body))
	return base64.RawURLEncoding.EncodeToString(h.Sum(nil))
}

func writeUnauthorized(w http.ResponseWriter) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusUnauthorized)
	_, _ = w.Write([]byte(`{"error":"unauthorized"}`))
}
