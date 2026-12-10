package team

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"
)

var ErrInvalidToken = errors.New("invalid team token")

type Identity struct {
	TeamID string
	Name   string
}

type Resolver interface {
	Resolve(ctx context.Context, token string) (Identity, error)
}

// Local accepts dev-token-team-01 through dev-token-team-16 for local testing.
type Local struct {
	teams map[string]Identity
}

func NewLocal() *Local {
	teams := make(map[string]Identity, 16)
	for i := 1; i <= 16; i++ {
		id := fmt.Sprintf("team-%02d", i)
		teams[fmt.Sprintf("dev-token-%s", id)] = Identity{
			TeamID: id,
			Name:   fmt.Sprintf("Team %02d", i),
		}
	}
	return &Local{teams: teams}
}

func (l *Local) Resolve(_ context.Context, token string) (Identity, error) {
	identity, ok := l.teams[strings.TrimSpace(token)]
	if !ok {
		return Identity{}, ErrInvalidToken
	}
	return identity, nil
}

// RCTF2 verifies an rCTF team token through the event's auth and profile API.
type RCTF2 struct {
	baseURL     string
	verifyPath  string
	profilePath string
	client      *http.Client

	mu    sync.Mutex
	cache map[string]cacheEntry
}

type cacheEntry struct {
	identity Identity
	expires  time.Time
}

type verifyPayload struct {
	Data struct {
		AuthToken string `json:"authToken"`
	} `json:"data"`
}

type profilePayload struct {
	Data struct {
		ID   json.RawMessage `json:"id"`
		Name string          `json:"name"`
	} `json:"data"`
}

func NewRCTF2(baseURL, verifyPath, profilePath string) *RCTF2 {
	return &RCTF2{
		baseURL:     strings.TrimRight(baseURL, "/"),
		verifyPath:  verifyPath,
		profilePath: profilePath,
		client:      &http.Client{Timeout: 10 * time.Second},
		cache:       make(map[string]cacheEntry),
	}
}

func (r *RCTF2) Resolve(ctx context.Context, token string) (Identity, error) {
	token = strings.TrimSpace(token)
	if token == "" {
		return Identity{}, ErrInvalidToken
	}
	r.mu.Lock()
	if entry, ok := r.cache[token]; ok && time.Now().Before(entry.expires) {
		r.mu.Unlock()
		return entry.identity, nil
	}
	r.mu.Unlock()

	verifyBody, _ := json.Marshal(map[string]string{"verifyToken": token})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost,
		r.baseURL+r.verifyPath, bytes.NewReader(verifyBody))
	if err != nil {
		return Identity{}, err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := r.client.Do(req)
	if err != nil {
		return Identity{}, fmt.Errorf("rctf verify: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden {
		return Identity{}, ErrInvalidToken
	}
	if resp.StatusCode < 200 || resp.StatusCode > 299 {
		return Identity{}, fmt.Errorf("rctf verify: status %d", resp.StatusCode)
	}
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return Identity{}, err
	}
	var verified verifyPayload
	if err := json.Unmarshal(raw, &verified); err != nil {
		return Identity{}, fmt.Errorf("rctf verify decode: %w", err)
	}
	if verified.Data.AuthToken == "" {
		return Identity{}, errors.New("rctf verify: missing authToken")
	}

	profileReq, err := http.NewRequestWithContext(ctx, http.MethodGet,
		r.baseURL+r.profilePath, nil)
	if err != nil {
		return Identity{}, err
	}
	profileReq.Header.Set("Authorization", "Bearer "+verified.Data.AuthToken)
	profileResp, err := r.client.Do(profileReq)
	if err != nil {
		return Identity{}, fmt.Errorf("rctf profile: %w", err)
	}
	defer profileResp.Body.Close()
	if profileResp.StatusCode == http.StatusUnauthorized || profileResp.StatusCode == http.StatusForbidden {
		return Identity{}, ErrInvalidToken
	}
	if profileResp.StatusCode < 200 || profileResp.StatusCode > 299 {
		return Identity{}, fmt.Errorf("rctf profile: status %d", profileResp.StatusCode)
	}
	profileRaw, err := io.ReadAll(io.LimitReader(profileResp.Body, 1<<20))
	if err != nil {
		return Identity{}, err
	}
	var profile profilePayload
	if err := json.Unmarshal(profileRaw, &profile); err != nil {
		return Identity{}, fmt.Errorf("rctf profile decode: %w", err)
	}
	id := strings.Trim(string(profile.Data.ID), "\"")
	if id == "" || id == "null" {
		return Identity{}, errors.New("rctf profile: missing id")
	}
	name := profile.Data.Name
	if name == "" {
		name = id
	}
	identity := Identity{TeamID: id, Name: name}

	r.mu.Lock()
	if len(r.cache) > 4096 {
		r.cache = make(map[string]cacheEntry)
	}
	r.cache[token] = cacheEntry{identity: identity, expires: time.Now().Add(5 * time.Minute)}
	r.mu.Unlock()
	return identity, nil
}
