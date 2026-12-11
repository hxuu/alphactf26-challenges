// Package core holds the orchestrator-owned runtime wiring shared by every
// backend package. It is intentionally small: frozen contracts stay in
// internal/config and internal/platform.
package core

import (
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"algeriaguessr/internal/platform"
)

// Config is the runtime configuration derived from environment variables.
// No production hostname, port, token or secret is ever hard-coded.
type Config struct {
	Platform platform.Config

	SessionSecret string
	Flag          string
	FrontendDir   string
	DataDir       string
	TilesPath     string
	GlyphsDir     string
	DBMaxConns    int32

	// LocRadiusKm is the distance at which a location guess scores zero.
	// The spec's 150 km local radius is replaced at runtime by this world
	// radius (linear falloff, same 700-point maximum).
	LocRadiusKm float64

	// Media storage. "local" keeps the DATA_DIR layout; "gcs" uses a bucket.
	MediaBackend       string
	GCSBucket          string
	GCSCredentialsFile string
	GCSPublicBase      string
}

func LoadConfig() (Config, error) {
	mode := env("PLATFORM_MODE", "local")
	if mode != "local" && mode != "rctf2" {
		return Config{}, fmt.Errorf("PLATFORM_MODE must be local or rctf2, got %q", mode)
	}

	port := env("PORT", "8080")
	listen := port
	if !strings.HasPrefix(listen, ":") {
		listen = ":" + listen
	}
	publicOrigin := env("PUBLIC_ORIGIN", "http://localhost:"+strings.TrimPrefix(listen, ":"))

	allowed := splitList(env("ALLOWED_ORIGINS", ""))
	if len(allowed) == 0 {
		allowed = []string{publicOrigin}
	}
	if mode == "local" {
		// The Vite dev server proxies /ws; its browser Origin must be accepted
		// in local mode only. Production sets ALLOWED_ORIGINS explicitly.
		allowed = appendUnique(allowed,
			"http://localhost:5173", "http://127.0.0.1:5173",
			"http://localhost:5174", "http://127.0.0.1:5174",
			"http://localhost:5175", "http://127.0.0.1:5175",
			"http://localhost:"+strings.TrimPrefix(listen, ":"),
			"http://127.0.0.1:"+strings.TrimPrefix(listen, ":"))
	}

	dataDir := env("DATA_DIR", "./data")
	flag := env("FLAG", "")
	trustHops, _ := strconv.Atoi(env("TRUST_PROXY_HOPS", "0"))
	maxConns, _ := strconv.Atoi(env("DB_MAX_CONNS", "10"))
	if maxConns < 1 {
		maxConns = 10
	}
	locRadius, err := strconv.ParseFloat(env("LOC_RADIUS_KM", "5000"), 64)
	if err != nil || locRadius <= 0 {
		return Config{}, fmt.Errorf("LOC_RADIUS_KM must be a positive number")
	}

	cfg := Config{
		Platform: platform.Config{
			Mode:               mode,
			ListenAddr:         listen,
			PublicOrigin:       publicOrigin,
			AllowedOrigins:     allowed,
			TrustProxyHops:     trustHops,
			DataDir:            dataDir,
			DatabaseURL:        env("DATABASE_URL", "postgres://algeriaguessr:algeriaguessr@localhost:5432/algeriaguessr?sslmode=disable"),
			ImageSigningSecret: env("IMAGE_SIGNING_SECRET", ""),
			AdminToken:         env("ADMIN_TOKEN", ""),
			AuthorUploadToken:  env("AUTHOR_UPLOAD_TOKEN", ""),
			StageDisplayToken:  env("STAGE_DISPLAY_TOKEN", ""),
			RCTFBaseURL:        env("RCTF_BASE_URL", ""),
			RCTFVerifyPath:     env("RCTF_VERIFY_PATH", "/api/v2/auth/verify"),
			RCTFProfilePath:    env("RCTF_PROFILE_PATH", "/api/v2/users/me"),
			RCTFScorePushURL:   env("RCTF_SCORE_PUSH_URL", ""),
			RCTFScorePushToken: env("RCTF_SCORE_PUSH_TOKEN", ""),
			RCTFChallengeID:    env("RCTF_CHALLENGE_ID", ""),
		},
		SessionSecret: env("SESSION_SECRET", ""),
		Flag:          flag,
		FrontendDir:   env("FRONTEND_DIR", "./frontend/dist"),
		DataDir:       dataDir,
		TilesPath:     env("TILES_PATH", filepath.Join(dataDir, "tiles", "algeria.pmtiles")),
		GlyphsDir:     env("GLYPHS_DIR", filepath.Join(dataDir, "glyphs")),
		DBMaxConns:    int32(maxConns),

		LocRadiusKm: locRadius,

		MediaBackend:       env("MEDIA_BACKEND", "local"),
		GCSBucket:          env("GCS_BUCKET", ""),
		GCSCredentialsFile: env("GCS_CREDENTIALS_FILE", ""),
		GCSPublicBase:      env("GCS_PUBLIC_BASE", ""),
	}

	if cfg.MediaBackend != "local" && cfg.MediaBackend != "gcs" {
		return Config{}, fmt.Errorf("MEDIA_BACKEND must be local or gcs, got %q", cfg.MediaBackend)
	}
	if cfg.MediaBackend == "gcs" && cfg.GCSBucket == "" {
		return Config{}, fmt.Errorf("GCS_BUCKET is required when MEDIA_BACKEND=gcs")
	}

	if mode == "local" {
		// Local-only development defaults. These are printed by main and are
		// never used outside PLATFORM_MODE=local.
		if cfg.Platform.AdminToken == "" {
			cfg.Platform.AdminToken = "dev-admin-token"
		}
		if cfg.Platform.AuthorUploadToken == "" {
			cfg.Platform.AuthorUploadToken = "dev-author-token"
		}
		if cfg.Platform.StageDisplayToken == "" {
			cfg.Platform.StageDisplayToken = "dev-stage-token"
		}
		if cfg.Platform.ImageSigningSecret == "" {
			cfg.Platform.ImageSigningSecret = "dev-image-signing-secret"
		}
		if cfg.SessionSecret == "" {
			cfg.SessionSecret = "dev-session-secret"
		}
		if cfg.Flag == "" {
			cfg.Flag = "Alphactf{local_test}"
		}
		if cfg.Platform.DatabaseURL == "" {
			cfg.Platform.DatabaseURL = "postgres://algeriaguessr:algeriaguessr@localhost:5432/algeriaguessr?sslmode=disable"
		}
	} else {
		var missing []string
		for name, v := range map[string]string{
			"ADMIN_TOKEN":          cfg.Platform.AdminToken,
			"STAGE_DISPLAY_TOKEN":  cfg.Platform.StageDisplayToken,
			"IMAGE_SIGNING_SECRET": cfg.Platform.ImageSigningSecret,
			"SESSION_SECRET":       cfg.SessionSecret,
			"FLAG":                 cfg.Flag,
			"DATABASE_URL":         cfg.Platform.DatabaseURL,
		} {
			if v == "" {
				missing = append(missing, name)
			}
		}
		if len(missing) > 0 {
			return Config{}, fmt.Errorf("PLATFORM_MODE=rctf2 requires env: %s", strings.Join(missing, ", "))
		}
	}

	for _, dir := range []string{
		filepath.Join(dataDir, "raw"),
		filepath.Join(dataDir, "served"),
		filepath.Join(dataDir, "thumbs"),
		filepath.Join(dataDir, "tiles"),
	} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return Config{}, fmt.Errorf("create data dir %s: %w", dir, err)
		}
	}

	return cfg, nil
}

func (c Config) SecureCookies() bool {
	return strings.HasPrefix(c.Platform.PublicOrigin, "https://")
}

func env(key, def string) string {
	if v, ok := os.LookupEnv(key); ok {
		return v
	}
	return def
}

func splitList(s string) []string {
	var out []string
	for _, p := range strings.Split(s, ",") {
		p = strings.TrimSpace(p)
		if p != "" {
			out = append(out, p)
		}
	}
	return out
}

func appendUnique(list []string, values ...string) []string {
	seen := make(map[string]struct{}, len(list)+len(values))
	for _, v := range list {
		seen[v] = struct{}{}
	}
	for _, v := range values {
		if _, ok := seen[v]; !ok {
			list = append(list, v)
			seen[v] = struct{}{}
		}
	}
	return list
}
