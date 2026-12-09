package platform

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

// RCTF2 is the environment-driven PLATFORM_MODE=rctf2 adapter stub.
//
// It deliberately knows nothing about the final event hostnames: every URL and
// path comes from platform.Config (RCTF_* environment variables). When the
// final rCTF v2 integration is available, only this file should need changes.
type RCTF2 struct {
	cfg    Config
	client *http.Client
}

func NewRCTF2(cfg Config) *RCTF2 {
	return &RCTF2{
		cfg: cfg,
		client: &http.Client{
			Timeout: 10 * time.Second,
		},
	}
}

type rctfVerifyPayload struct {
	Data struct {
		AuthToken string `json:"authToken"`
	} `json:"data"`
}

type rctfProfilePayload struct {
	Data struct {
		ID   string `json:"id"`
		Name string `json:"name"`
	} `json:"data"`
}

func (r *RCTF2) VerifyTeamToken(ctx context.Context, token string) (TeamIdentity, error) {
	if token == "" {
		return TeamIdentity{}, ErrInvalidToken
	}
	if r.cfg.RCTFBaseURL == "" {
		return TeamIdentity{}, errors.New("rctf2: RCTF_BASE_URL is not configured")
	}
	verifyPath := r.cfg.RCTFVerifyPath
	if verifyPath == "" {
		verifyPath = "/api/v2/auth/verify"
	}
	verifyBody, _ := json.Marshal(map[string]string{"verifyToken": token})
	verifyReq, err := http.NewRequestWithContext(ctx, http.MethodPost,
		strings.TrimRight(r.cfg.RCTFBaseURL, "/")+verifyPath, bytes.NewReader(verifyBody))
	if err != nil {
		return TeamIdentity{}, err
	}
	verifyReq.Header.Set("Content-Type", "application/json")
	verifyResp, err := r.client.Do(verifyReq)
	if err != nil {
		return TeamIdentity{}, fmt.Errorf("rctf2 verify: %w", err)
	}
	defer verifyResp.Body.Close()
	if verifyResp.StatusCode == http.StatusUnauthorized || verifyResp.StatusCode == http.StatusForbidden {
		return TeamIdentity{}, ErrInvalidToken
	}
	if verifyResp.StatusCode < 200 || verifyResp.StatusCode > 299 {
		return TeamIdentity{}, fmt.Errorf("rctf2 verify: unexpected status %d", verifyResp.StatusCode)
	}
	verifyRaw, err := io.ReadAll(io.LimitReader(verifyResp.Body, 1<<20))
	if err != nil {
		return TeamIdentity{}, err
	}
	var verified rctfVerifyPayload
	if err := json.Unmarshal(verifyRaw, &verified); err != nil {
		return TeamIdentity{}, fmt.Errorf("rctf2 verify: decode: %w", err)
	}
	authToken := verified.Data.AuthToken
	if authToken == "" {
		return TeamIdentity{}, errors.New("rctf2 verify: response has no authToken")
	}

	profilePath := r.cfg.RCTFProfilePath
	if profilePath == "" {
		profilePath = "/api/v2/users/me"
	}
	profileReq, err := http.NewRequestWithContext(ctx, http.MethodGet,
		strings.TrimRight(r.cfg.RCTFBaseURL, "/")+profilePath, nil)
	if err != nil {
		return TeamIdentity{}, err
	}
	profileReq.Header.Set("Authorization", "Bearer "+authToken)
	profileResp, err := r.client.Do(profileReq)
	if err != nil {
		return TeamIdentity{}, fmt.Errorf("rctf2 profile: %w", err)
	}
	defer profileResp.Body.Close()
	if profileResp.StatusCode == http.StatusUnauthorized || profileResp.StatusCode == http.StatusForbidden {
		return TeamIdentity{}, ErrInvalidToken
	}
	if profileResp.StatusCode < 200 || profileResp.StatusCode > 299 {
		return TeamIdentity{}, fmt.Errorf("rctf2 profile: unexpected status %d", profileResp.StatusCode)
	}
	profileRaw, err := io.ReadAll(io.LimitReader(profileResp.Body, 1<<20))
	if err != nil {
		return TeamIdentity{}, err
	}
	var profile rctfProfilePayload
	if err := json.Unmarshal(profileRaw, &profile); err != nil {
		return TeamIdentity{}, fmt.Errorf("rctf2 profile: decode: %w", err)
	}
	if profile.Data.ID == "" {
		return TeamIdentity{}, errors.New("rctf2 profile: response has no id")
	}
	name := profile.Data.Name
	if name == "" {
		name = profile.Data.ID
	}
	return TeamIdentity{TeamID: profile.Data.ID, Name: name}, nil
}

func (r *RCTF2) VerifyAdminToken(_ context.Context, token string) (AdminIdentity, error) {
	// The game's own admin token remains application-managed in rctf2 mode.
	if r.cfg.AdminToken == "" || token != r.cfg.AdminToken {
		return AdminIdentity{}, ErrInvalidToken
	}
	return AdminIdentity{AdminID: "admin", Name: "Organizer"}, nil
}

func (r *RCTF2) VerifyAuthorToken(_ context.Context, token string) bool {
	return r.cfg.AuthorUploadToken != "" && token == r.cfg.AuthorUploadToken
}

func (r *RCTF2) VerifyStageToken(_ context.Context, token string) bool {
	return r.cfg.StageDisplayToken != "" && token == r.cfg.StageDisplayToken
}

func (r *RCTF2) SeedTeams(_ context.Context) ([]TeamIdentity, error) {
	// Teams are authoritative in rCTF v2; rows are created on first login.
	return nil, nil
}

func (r *RCTF2) PushScore(ctx context.Context, req ScorePushRequest) error {
	// The game owns its live leaderboard. An event-specific score sink is
	// optional until infrastructure supplies a concrete webhook.
	if r.cfg.RCTFScorePushURL == "" {
		return nil
	}
	body, err := json.Marshal(map[string]any{
		"challenge_id":    r.cfg.RCTFChallengeID,
		"team_id":         req.TeamID,
		"points":          req.Points,
		"idempotency_key": req.IdempotencyKey,
	})
	if err != nil {
		return err
	}
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, r.cfg.RCTFScorePushURL, bytes.NewReader(body))
	if err != nil {
		return err
	}
	httpReq.Header.Set("Content-Type", "application/json")
	if r.cfg.RCTFScorePushToken != "" {
		httpReq.Header.Set("Authorization", "Bearer "+r.cfg.RCTFScorePushToken)
	}
	resp, err := r.client.Do(httpReq)
	if err != nil {
		return fmt.Errorf("rctf2 score push: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode > 299 {
		snippet, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		return fmt.Errorf("rctf2 score push: status %d: %s", resp.StatusCode, strings.TrimSpace(string(snippet)))
	}
	return nil
}
