package api

import (
	"context"
	"net/http"
	"strings"

	"echofeed/internal/db"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

type createPostRequest struct {
	Body string `json:"body"`
}

func (s *Server) handleFeed(w http.ResponseWriter, r *http.Request) {
	team, err := s.teamDB(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
		return
	}
	posts, err := queryFeed(r.Context(), team)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"posts": posts})
}

func (s *Server) handleCreatePost(w http.ResponseWriter, r *http.Request) {
	userID, _ := userFrom(r.Context())
	var request createPostRequest
	if !decodeJSON(w, r, &request) {
		return
	}
	body := strings.TrimSpace(request.Body)
	if body == "" || len(body) > 500 {
		writeError(w, http.StatusBadRequest, "invalid_request", "Post body must be 1..500 characters")
		return
	}
	team, err := s.teamDB(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
		return
	}
	postID := uuid.New()
	var createdAt = nowUTC()
	if _, err := team.App.Exec(r.Context(), `INSERT INTO posts (id, author_id, body, created_at) VALUES ($1, $2, $3, $4)`,
		postID, userID, body, createdAt); err != nil {
		writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
		return
	}
	post, err := queryPost(r.Context(), team, postID.String())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"post": post})
}

func (s *Server) handleUserProfile(w http.ResponseWriter, r *http.Request) {
	handle := strings.ToLower(strings.TrimSpace(chi.URLParam(r, "handle")))
	if handle == "" {
		writeError(w, http.StatusNotFound, "not_found", "User not found")
		return
	}
	team, err := s.teamDB(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
		return
	}
	user, err := loadPublicUser(r.Context(), team, handle)
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found", "User not found")
		return
	}
	var followers, following int
	_ = team.App.QueryRow(r.Context(), `SELECT COUNT(*) FROM follows WHERE followed_id = $1`, user.ID).Scan(&followers)
	_ = team.App.QueryRow(r.Context(), `SELECT COUNT(*) FROM follows WHERE follower_id = $1`, user.ID).Scan(&following)
	posts, err := queryUserPosts(r.Context(), team, user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
		return
	}
	isFollowing := false
	if userID, ok := userFrom(r.Context()); ok {
		_ = team.App.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM follows WHERE follower_id = $1 AND followed_id = $2)`,
			userID, user.ID).Scan(&isFollowing)
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"user":         user,
		"posts":        posts,
		"followers":    followers,
		"following":    following,
		"is_following": isFollowing,
	})
}

func (s *Server) handleFollow(w http.ResponseWriter, r *http.Request) {
	s.setFollow(w, r, true)
}

func (s *Server) handleUnfollow(w http.ResponseWriter, r *http.Request) {
	s.setFollow(w, r, false)
}

func (s *Server) setFollow(w http.ResponseWriter, r *http.Request, follow bool) {
	userID, _ := userFrom(r.Context())
	target := strings.TrimSpace(chi.URLParam(r, "id"))
	if _, err := uuid.Parse(target); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_request", "Invalid user id")
		return
	}
	if target == userID {
		writeError(w, http.StatusBadRequest, "invalid_request", "You cannot follow yourself")
		return
	}
	team, err := s.teamDB(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
		return
	}
	var exists bool
	if err := team.App.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM users WHERE id = $1)`, target).Scan(&exists); err != nil || !exists {
		writeError(w, http.StatusNotFound, "not_found", "User not found")
		return
	}
	if follow {
		_, err = team.App.Exec(r.Context(), `INSERT INTO follows (follower_id, followed_id, created_at)
			VALUES ($1, $2, NOW()) ON CONFLICT DO NOTHING`, userID, target)
	} else {
		_, err = team.App.Exec(r.Context(), `DELETE FROM follows WHERE follower_id = $1 AND followed_id = $2`, userID, target)
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleSearch(w http.ResponseWriter, r *http.Request) {
	query := strings.TrimSpace(r.URL.Query().Get("q"))
	if len([]byte(query)) > 64 {
		writeError(w, http.StatusBadRequest, "invalid_request", "Search query is too long")
		return
	}
	team, err := s.teamDB(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
		return
	}
	rows, err := team.App.Query(r.Context(), `SELECT id::text, username, bio, COALESCE(avatar_url, ''), created_at
		FROM users
		WHERE username ILIKE $1 OR bio ILIKE $1
		ORDER BY username
		LIMIT 20`, "%"+query+"%")
	if err != nil {
		writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
		return
	}
	defer rows.Close()
	users := make([]publicUser, 0)
	for rows.Next() {
		var user publicUser
		var avatar string
		if err := rows.Scan(&user.ID, &user.Username, &user.Bio, &avatar, &user.CreatedAt); err != nil {
			writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
			return
		}
		if avatar != "" {
			user.AvatarURL = &avatar
		}
		users = append(users, user)
	}
	writeJSON(w, http.StatusOK, map[string]any{"users": users})
}

func queryFeed(ctx context.Context, team *db.Team) ([]postJSON, error) {
	rows, err := team.App.Query(ctx, `SELECT p.id::text, p.body, p.created_at, u.id::text, u.username
		FROM posts p JOIN users u ON u.id = p.author_id
		ORDER BY p.created_at DESC LIMIT 50`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return scanPosts(rows)
}

func queryUserPosts(ctx context.Context, team *db.Team, userID string) ([]postJSON, error) {
	rows, err := team.App.Query(ctx, `SELECT p.id::text, p.body, p.created_at, u.id::text, u.username
		FROM posts p JOIN users u ON u.id = p.author_id
		WHERE p.author_id = $1
		ORDER BY p.created_at DESC LIMIT 50`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return scanPosts(rows)
}

func scanPosts(rows pgx.Rows) ([]postJSON, error) {
	posts := make([]postJSON, 0)
	for rows.Next() {
		var post postJSON
		if err := rows.Scan(&post.ID, &post.Body, &post.CreatedAt, &post.Author.ID, &post.Author.Username); err != nil {
			return nil, err
		}
		posts = append(posts, post)
	}
	return posts, rows.Err()
}

func queryPost(ctx context.Context, team *db.Team, postID string) (postJSON, error) {
	var post postJSON
	err := team.App.QueryRow(ctx, `SELECT p.id::text, p.body, p.created_at, u.id::text, u.username
		FROM posts p JOIN users u ON u.id = p.author_id WHERE p.id = $1`, postID).Scan(
		&post.ID, &post.Body, &post.CreatedAt, &post.Author.ID, &post.Author.Username)
	return post, err
}

func loadPublicUser(ctx context.Context, team *db.Team, handle string) (publicUser, error) {
	var user publicUser
	var avatar string
	err := team.App.QueryRow(ctx, `SELECT id::text, username, bio, COALESCE(avatar_url, ''), created_at
		FROM users WHERE lower(username) = $1`, handle).Scan(
		&user.ID, &user.Username, &user.Bio, &avatar, &user.CreatedAt)
	if err != nil {
		return publicUser{}, err
	}
	if avatar != "" {
		user.AvatarURL = &avatar
	}
	return user, nil
}
