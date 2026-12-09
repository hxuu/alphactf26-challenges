package platform

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestRCTF2VerifyTeamTokenUsesVerifyThenProfile(t *testing.T) {
	var sawVerify, sawProfile bool
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/v2/auth/verify":
			sawVerify = true
			if r.Method != http.MethodPost {
				t.Errorf("verify method = %s, want POST", r.Method)
			}
			var body map[string]string
			if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
				t.Errorf("decode verify body: %v", err)
			}
			if body["verifyToken"] != "team-token" {
				t.Errorf("verifyToken = %q", body["verifyToken"])
			}
			_ = json.NewEncoder(w).Encode(map[string]any{
				"data": map[string]any{"authToken": "auth-token"},
			})
		case "/api/v2/users/me":
			sawProfile = true
			if got := r.Header.Get("Authorization"); got != "Bearer auth-token" {
				t.Errorf("profile Authorization = %q", got)
			}
			_ = json.NewEncoder(w).Encode(map[string]any{
				"data": map[string]any{"id": "team-42", "name": "Team 42"},
			})
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	cfg := Config{
		RCTFBaseURL:     srv.URL,
		RCTFVerifyPath:  "/api/v2/auth/verify",
		RCTFProfilePath: "/api/v2/users/me",
	}
	adapter := NewRCTF2(cfg)
	team, err := adapter.VerifyTeamToken(context.Background(), "team-token")
	if err != nil {
		t.Fatalf("VerifyTeamToken: %v", err)
	}
	if !sawVerify || !sawProfile {
		t.Fatalf("requests: verify=%v profile=%v", sawVerify, sawProfile)
	}
	if team.TeamID != "team-42" || team.Name != "Team 42" {
		t.Fatalf("team = %+v", team)
	}
}

func TestRCTF2VerifyTeamTokenRejectsUnauthorized(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusUnauthorized)
	}))
	defer srv.Close()

	adapter := NewRCTF2(Config{RCTFBaseURL: srv.URL})
	_, err := adapter.VerifyTeamToken(context.Background(), "bad-token")
	if !errors.Is(err, ErrInvalidToken) {
		t.Fatalf("err = %v, want ErrInvalidToken", err)
	}
}

func TestRCTF2ScorePushIsOptional(t *testing.T) {
	adapter := NewRCTF2(Config{})
	if err := adapter.PushScore(context.Background(), ScorePushRequest{}); err != nil {
		t.Fatalf("PushScore without sink: %v", err)
	}
}
