// Package platform defines the frozen swappable boundary between AlgeriaGuessr v2.0
// and the external CTF platform (local mock first, rCTF v2 later).
// Mirrors 09-local-first-and-infra-adapter.md.
package platform

import "context"

type TeamIdentity struct {
	TeamID string
	Name   string
}

type AdminIdentity struct {
	AdminID string
	Name    string
}

type AuthProvider interface {
	VerifyTeamToken(ctx context.Context, token string) (TeamIdentity, error)
	VerifyAdminToken(ctx context.Context, token string) (AdminIdentity, error)
	VerifyAuthorToken(ctx context.Context, token string) bool
	VerifyStageToken(ctx context.Context, token string) bool
	SeedTeams(ctx context.Context) ([]TeamIdentity, error)
}

type ScorePushRequest struct {
	OutboxID       int64
	TeamID         string
	Points         int // 0..500 (0 when team is DISQUALIFIED)
	IdempotencyKey string
}

type ScoreboardPusher interface {
	PushScore(ctx context.Context, req ScorePushRequest) error
}

type Config struct {
	Mode               string   // "local" (default) | "rctf2"
	ListenAddr         string   // default ":8080" (matches Traefik static convention)
	PublicOrigin       string   // e.g. "http://localhost:8080"
	AllowedOrigins     []string // env ALLOWED_ORIGINS / PUBLIC_ORIGIN
	TrustProxyHops     int      // 0 locally, 1 behind Traefik/Caddy/cloudflared
	DataDir            string   // persistent volume path for raw/served/thumbs images & algeria.pmtiles
	DatabaseURL        string   // PostgreSQL DSN
	ImageSigningSecret string   // HMAC secret for signed image URLs

	// Role tokens (env-driven; dev defaults ONLY in local mode)
	AdminToken        string
	AuthorUploadToken string
	StageDisplayToken string

	// rCTF v2 settings (used only when Mode == "rctf2"; subject to final event infra)
	RCTFBaseURL        string
	RCTFVerifyPath     string // default "/api/v2/auth/verify"
	RCTFProfilePath    string // default "/api/v1/users/me"
	RCTFScorePushURL   string
	RCTFScorePushToken string
	RCTFChallengeID    string
}
