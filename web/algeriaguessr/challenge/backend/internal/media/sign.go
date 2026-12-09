package media

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"algeriaguessr/internal/config"
)

// Token kinds.
const (
	TokenKindRound   = "round"
	TokenKindSummary = "summary"
)

// SignedToken is the payload bound into every media URL. The HMAC covers the
// whole payload, so scope, client_id, session_id and round cannot be swapped.
type SignedToken struct {
	Kind      string `json:"k"`
	Scope     string `json:"s"`
	ClientID  string `json:"c"`
	TeamID    string `json:"t,omitempty"`
	SessionID string `json:"sid,omitempty"`
	ImageID   string `json:"iid,omitempty"`
	Round     int    `json:"r,omitempty"`
	Exp       int64  `json:"e"`
}

var (
	// ErrTokenExpired is returned once the signed URL TTL has passed.
	ErrTokenExpired = errors.New("media token expired")
	// ErrTokenInvalid is returned for malformed or tampered tokens.
	ErrTokenInvalid = errors.New("media token invalid")
)

// Signer issues and verifies HMAC-signed media tokens.
type Signer struct {
	secret []byte
	now    func() time.Time
}

func NewSigner(secret string) (*Signer, error) {
	if strings.TrimSpace(secret) == "" {
		return nil, fmt.Errorf("IMAGE_SIGNING_SECRET is empty")
	}
	return &Signer{secret: []byte(secret), now: time.Now}, nil
}

// RoundTTL is duration + REVEAL_SECONDS + barrier + IMAGE_URL_BUFFER_SECONDS.
func RoundTTL(durationS int) time.Duration {
	ttl := time.Duration(durationS+config.RevealSeconds+config.ImageURLBufferSeconds)*time.Second +
		config.ImageReadyBarrierMax
	if ttl < time.Second {
		ttl = time.Second
	}
	return ttl
}

// SummaryTTL is SUMMARY_IMAGE_TTL_SECONDS.
func SummaryTTL() time.Duration {
	return time.Duration(config.SummaryImageTTLSeconds) * time.Second
}

// Sign returns a URL-safe token.
func (s *Signer) Sign(t SignedToken) string {
	payload, _ := json.Marshal(t)
	body := base64.RawURLEncoding.EncodeToString(payload)
	mac := hmac.New(sha256.New, s.secret)
	mac.Write([]byte(body))
	sig := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	return body + "." + sig
}

// Verify parses and validates a token's signature and expiry.
func (s *Signer) Verify(token string) (SignedToken, error) {
	body, sig, ok := strings.Cut(token, ".")
	if !ok || body == "" || sig == "" {
		return SignedToken{}, ErrTokenInvalid
	}
	mac := hmac.New(sha256.New, s.secret)
	mac.Write([]byte(body))
	want := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	if !hmac.Equal([]byte(sig), []byte(want)) {
		return SignedToken{}, ErrTokenInvalid
	}
	raw, err := base64.RawURLEncoding.DecodeString(body)
	if err != nil {
		return SignedToken{}, ErrTokenInvalid
	}
	var t SignedToken
	if err := json.Unmarshal(raw, &t); err != nil {
		return SignedToken{}, ErrTokenInvalid
	}
	if t.Exp <= 0 {
		return SignedToken{}, ErrTokenInvalid
	}
	if s.now().Unix() > t.Exp {
		// Return the decoded payload alongside the error so callers can log the
		// offending team/session for review-only access anomalies.
		return t, ErrTokenExpired
	}
	return t, nil
}

// RoundURL builds the relative signed URL for an encrypted round blob.
func (s *Signer) RoundURL(scope, clientID, teamID, sessionID string, round int, durationS int) (string, int64) {
	exp := s.now().Add(RoundTTL(durationS)).Unix()
	tok := s.Sign(SignedToken{
		Kind: TokenKindRound, Scope: scope, ClientID: clientID, TeamID: teamID,
		SessionID: sessionID, Round: round, Exp: exp,
	})
	return "/media/round/" + tok, exp
}

// SummaryURL builds the relative signed URL for a plaintext summary thumbnail.
func (s *Signer) SummaryURL(scope, clientID, teamID, sessionID, imageID string) (string, int64) {
	exp := s.now().Add(SummaryTTL()).Unix()
	tok := s.Sign(SignedToken{
		Kind: TokenKindSummary, Scope: scope, ClientID: clientID, TeamID: teamID,
		SessionID: sessionID, ImageID: imageID, Exp: exp,
	})
	return "/media/summary/" + tok, exp
}
