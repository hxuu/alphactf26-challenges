package api

import (
	"context"
	"net/http"
	"strings"

	"echofeed/internal/db"
	"echofeed/internal/sessioncode"

	"github.com/google/uuid"
)

type sessionLoginRequest struct {
	Username    string `json:"username"`
	SessionCode string `json:"session_code"`
}

type sessionResponse struct {
	AccessToken string      `json:"access_token"`
	ExpiresIn   int         `json:"expires_in"`
	User        privateUser `json:"user"`
}

func (s *Server) handleSessionLogin(w http.ResponseWriter, r *http.Request) {
	var request sessionLoginRequest
	if !decodeJSON(w, r, &request) {
		return
	}
	username := strings.ToLower(strings.TrimSpace(request.Username))
	if username == "" || strings.TrimSpace(request.SessionCode) == "" {
		writeError(w, http.StatusUnauthorized, "invalid_session", "Invalid username or session code")
		return
	}
	team, err := s.teamDB(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
		return
	}
	var userID uuid.UUID
	var canonicalUsername string
	if err := team.App.QueryRow(r.Context(), `SELECT id, username FROM users WHERE lower(username) = $1`, username).Scan(&userID, &canonicalUsername); err != nil {
		writeError(w, http.StatusUnauthorized, "invalid_session", "Invalid username or session code")
		return
	}
	if !sessioncode.Verify(s.cfg.SessionSecret, canonicalUsername, request.SessionCode) {
		writeError(w, http.StatusUnauthorized, "invalid_session", "Invalid username or session code")
		return
	}
	access, expiresIn, err := s.signAccess(userID.String(), team.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
		return
	}
	user, err := loadPrivateUser(r.Context(), team, userID.String())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
		return
	}
	writeJSON(w, http.StatusOK, sessionResponse{
		AccessToken: access,
		ExpiresIn:   expiresIn,
		User:        user,
	})
}

func (s *Server) handleMe(w http.ResponseWriter, r *http.Request) {
	userID, _ := userFrom(r.Context())
	team, err := s.teamDB(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
		return
	}
	user, err := loadPrivateUser(r.Context(), team, userID)
	if err != nil {
		writeError(w, http.StatusUnauthorized, "unauthorized", "Authentication required")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"user": user})
}

func loadPrivateUser(ctx context.Context, team *db.Team, userID string) (privateUser, error) {
	var user privateUser
	var avatar string
	err := team.App.QueryRow(ctx, `SELECT id::text, username, bio, COALESCE(avatar_url, ''), created_at
		FROM users WHERE id = $1`, userID).Scan(
		&user.ID, &user.Username, &user.Bio, &avatar, &user.CreatedAt)
	if err != nil {
		return privateUser{}, err
	}
	if avatar != "" {
		user.AvatarURL = &avatar
	}
	return user, nil
}
