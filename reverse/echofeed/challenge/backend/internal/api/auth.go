package api

import (
	"context"
	"errors"
	"net/http"
	"regexp"
	"strings"
	"time"

	"echofeed/internal/db"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"golang.org/x/crypto/bcrypt"
)

var usernamePattern = regexp.MustCompile(`^[a-z0-9_]{3,24}$`)

type registerRequest struct {
	Username string `json:"username"`
	Email    string `json:"email"`
	Password string `json:"password"`
}

type loginRequest struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

type refreshRequest struct {
	RefreshToken string `json:"refresh_token"`
}

type changePasswordRequest struct {
	CurrentPassword string `json:"current_password"`
	NewPassword     string `json:"new_password"`
}

type tokenResponse struct {
	AccessToken  string      `json:"access_token"`
	RefreshToken string      `json:"refresh_token"`
	ExpiresIn    int         `json:"expires_in"`
	User         privateUser `json:"user"`
}

func (s *Server) handleRegister(w http.ResponseWriter, r *http.Request) {
	var request registerRequest
	if !decodeJSON(w, r, &request) {
		return
	}
	username := strings.ToLower(strings.TrimSpace(request.Username))
	email := strings.ToLower(strings.TrimSpace(request.Email))
	if !usernamePattern.MatchString(username) || !strings.Contains(email, "@") || len(email) > 254 || !validPassword(request.Password) {
		writeError(w, http.StatusBadRequest, "invalid_request", "Request could not be processed")
		return
	}
	team, err := s.teamDB(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
		return
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(request.Password), 10)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
		return
	}
	userID := uuid.New()
	_, err = team.App.Exec(r.Context(), `INSERT INTO users
		(id, username, email, password_hash, bio, avatar_url, created_at, is_npc)
		VALUES ($1, $2, $3, $4, '', NULL, $5, FALSE)`,
		userID, username, email, string(hash), time.Now().UTC())
	if err != nil {
		if isUniqueViolation(err) {
			writeError(w, http.StatusConflict, "account_exists", "Account already exists")
			return
		}
		writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
		return
	}
	s.respondWithTokens(w, r.Context(), team, userID, http.StatusCreated)
}

func (s *Server) handleLogin(w http.ResponseWriter, r *http.Request) {
	var request loginRequest
	if !decodeJSON(w, r, &request) {
		return
	}
	identifier := strings.ToLower(strings.TrimSpace(request.Username))
	if identifier == "" || request.Password == "" {
		writeError(w, http.StatusUnauthorized, "invalid_credentials", "Invalid credentials")
		return
	}
	team, err := s.teamDB(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
		return
	}
	var userID uuid.UUID
	var passwordHash string
	err = team.App.QueryRow(r.Context(), `SELECT id, password_hash FROM users
		WHERE lower(username) = $1 OR lower(email) = $1`, identifier).Scan(&userID, &passwordHash)
	if err != nil || bcrypt.CompareHashAndPassword([]byte(passwordHash), []byte(request.Password)) != nil {
		writeError(w, http.StatusUnauthorized, "invalid_credentials", "Invalid credentials")
		return
	}
	s.respondWithTokens(w, r.Context(), team, userID, http.StatusOK)
}

func (s *Server) handleRefresh(w http.ResponseWriter, r *http.Request) {
	var request refreshRequest
	if !decodeJSON(w, r, &request) {
		return
	}
	if request.RefreshToken == "" {
		writeError(w, http.StatusUnauthorized, "unauthorized", "Authentication required")
		return
	}
	team, err := s.teamDB(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
		return
	}
	hash := tokenHash(request.RefreshToken)
	var userID uuid.UUID
	var expiresAt time.Time
	var revokedAt *time.Time
	err = team.App.QueryRow(r.Context(), `SELECT account_id, expires_at, revoked_at
		FROM refresh_sessions WHERE token_hash = $1`, hash).Scan(&userID, &expiresAt, &revokedAt)
	if err != nil || revokedAt != nil || time.Now().After(expiresAt) {
		writeError(w, http.StatusUnauthorized, "unauthorized", "Authentication required")
		return
	}
	if _, err := team.App.Exec(r.Context(), `UPDATE refresh_sessions SET revoked_at = NOW() WHERE token_hash = $1`, hash); err != nil {
		writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
		return
	}
	s.respondWithTokens(w, r.Context(), team, userID, http.StatusOK)
}

func (s *Server) handleLogout(w http.ResponseWriter, r *http.Request) {
	var request refreshRequest
	if !decodeJSON(w, r, &request) {
		return
	}
	team, err := s.teamDB(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
		return
	}
	if request.RefreshToken != "" {
		_, _ = team.App.Exec(r.Context(), `UPDATE refresh_sessions SET revoked_at = NOW() WHERE token_hash = $1`, tokenHash(request.RefreshToken))
	}
	w.WriteHeader(http.StatusNoContent)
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

func (s *Server) handleChangePassword(w http.ResponseWriter, r *http.Request) {
	userID, _ := userFrom(r.Context())
	var request changePasswordRequest
	if !decodeJSON(w, r, &request) {
		return
	}
	if !validPassword(request.NewPassword) {
		writeError(w, http.StatusBadRequest, "invalid_password", "Password does not meet policy")
		return
	}
	team, err := s.teamDB(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
		return
	}
	var currentHash string
	if err := team.App.QueryRow(r.Context(), `SELECT password_hash FROM users WHERE id = $1`, userID).Scan(&currentHash); err != nil {
		writeError(w, http.StatusUnauthorized, "unauthorized", "Authentication required")
		return
	}
	if bcrypt.CompareHashAndPassword([]byte(currentHash), []byte(request.CurrentPassword)) != nil {
		writeError(w, http.StatusBadRequest, "invalid_credentials", "Current password is incorrect")
		return
	}
	newHash, err := bcrypt.GenerateFromPassword([]byte(request.NewPassword), 10)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
		return
	}
	if _, err := team.App.Exec(r.Context(), `UPDATE users SET password_hash = $1 WHERE id = $2`, string(newHash), userID); err != nil {
		writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
		return
	}
	_, _ = team.App.Exec(r.Context(), `UPDATE refresh_sessions SET revoked_at = NOW() WHERE account_id = $1 AND revoked_at IS NULL`, userID)
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) respondWithTokens(w http.ResponseWriter, ctx context.Context, team *db.Team, userID uuid.UUID, status int) {
	access, expiresIn, err := s.signAccess(userID.String(), team.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
		return
	}
	refresh := randomToken()
	now := time.Now().UTC()
	if _, err := team.App.Exec(ctx, `INSERT INTO refresh_sessions
		(token_hash, account_id, created_at, expires_at, revoked_at)
		VALUES ($1, $2, $3, $4, NULL)`,
		tokenHash(refresh), userID, now, now.Add(refreshTokenTTL)); err != nil {
		writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
		return
	}
	user, err := loadPrivateUser(ctx, team, userID.String())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
		return
	}
	writeJSON(w, status, tokenResponse{
		AccessToken:  access,
		RefreshToken: refresh,
		ExpiresIn:    expiresIn,
		User:         user,
	})
}

func loadPrivateUser(ctx context.Context, team *db.Team, userID string) (privateUser, error) {
	var user privateUser
	var avatar string
	err := team.App.QueryRow(ctx, `SELECT id, username, email, bio, COALESCE(avatar_url, ''), created_at
		FROM users WHERE id = $1`, userID).Scan(
		&user.ID, &user.Username, &user.Email, &user.Bio, &avatar, &user.CreatedAt)
	if err != nil {
		return privateUser{}, err
	}
	if avatar != "" {
		user.AvatarURL = &avatar
	}
	return user, nil
}

func validPassword(password string) bool {
	return len(password) >= 8 && len(password) <= 128
}

func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}

var _ = pgx.ErrNoRows
