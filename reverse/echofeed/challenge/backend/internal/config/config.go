package config

import (
	"encoding/hex"
	"fmt"
	"os"
	"strings"
)

type Config struct {
	Mode             string
	Addr             string
	AdminDatabaseURL string
	JWTSecret        string
	RoleSecret       string
	RootSecret       []byte
	Flag             string
	RCTFBaseURL      string
	RCTFVerifyPath   string
	RCTFProfilePath  string
}

func Load() (Config, error) {
	cfg := Config{
		Mode:             env("PLATFORM_MODE", "local"),
		Addr:             ":" + env("PORT", "8080"),
		AdminDatabaseURL: os.Getenv("DATABASE_URL"),
		JWTSecret:        os.Getenv("JWT_SECRET"),
		RoleSecret:       os.Getenv("ROLE_SECRET"),
		Flag:             os.Getenv("FLAG"),
		RCTFBaseURL:      os.Getenv("RCTF_BASE_URL"),
		RCTFVerifyPath:   env("RCTF_VERIFY_PATH", "/api/v2/auth/verify"),
		RCTFProfilePath:  env("RCTF_PROFILE_PATH", "/api/v2/users/me"),
	}
	rootHex := strings.TrimSpace(os.Getenv("LEGACY_ROOT_SECRET"))
	if rootHex == "" {
		return Config{}, fmt.Errorf("LEGACY_ROOT_SECRET is required")
	}
	root, err := hex.DecodeString(rootHex)
	if err != nil || len(root) != 32 {
		return Config{}, fmt.Errorf("LEGACY_ROOT_SECRET must be 32-byte hex")
	}
	cfg.RootSecret = root
	if cfg.AdminDatabaseURL == "" {
		return Config{}, fmt.Errorf("DATABASE_URL is required")
	}
	if cfg.JWTSecret == "" {
		return Config{}, fmt.Errorf("JWT_SECRET is required")
	}
	if cfg.RoleSecret == "" {
		return Config{}, fmt.Errorf("ROLE_SECRET is required")
	}
	if cfg.Flag == "" {
		return Config{}, fmt.Errorf("FLAG is required")
	}
	if cfg.Mode == "rctf2" && cfg.RCTFBaseURL == "" {
		return Config{}, fmt.Errorf("RCTF_BASE_URL is required in rctf2 mode")
	}
	return cfg, nil
}

func env(key, fallback string) string {
	if value := strings.TrimSpace(os.Getenv(key)); value != "" {
		return value
	}
	return fallback
}
