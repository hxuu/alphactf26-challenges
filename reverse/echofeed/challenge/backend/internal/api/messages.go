package api

import (
	"context"
	"net/http"
	"strings"
	"time"

	"echofeed/internal/db"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
)

type sendMessageRequest struct {
	Body string `json:"body"`
}

func (s *Server) handleConversations(w http.ResponseWriter, r *http.Request) {
	userID, _ := userFrom(r.Context())
	team, err := s.teamDB(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
		return
	}
	rows, err := team.App.Query(r.Context(), `SELECT c.id::text, other.user_id::text, u.username,
			COALESCE(last.body, ''), COALESCE(last.created_at, c.created_at)
		FROM conversations c
		JOIN conversation_participants me ON me.conversation_id = c.id AND me.user_id = $1
		JOIN conversation_participants other ON other.conversation_id = c.id AND other.user_id <> $1
		JOIN users u ON u.id = other.user_id
		LEFT JOIN LATERAL (
			SELECT body, created_at FROM messages
			WHERE conversation_id = c.id ORDER BY created_at DESC LIMIT 1
		) last ON TRUE
		ORDER BY COALESCE(last.created_at, c.created_at) DESC`, userID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
		return
	}
	defer rows.Close()
	conversations := make([]conversationJSON, 0)
	for rows.Next() {
		var conversation conversationJSON
		if err := rows.Scan(&conversation.ID, &conversation.OtherUserID, &conversation.OtherUsername,
			&conversation.LastMessage, &conversation.LastMessageAt); err != nil {
			writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
			return
		}
		conversations = append(conversations, conversation)
	}
	writeJSON(w, http.StatusOK, map[string]any{"conversations": conversations})
}

func (s *Server) handleConversationMessages(w http.ResponseWriter, r *http.Request) {
	userID, _ := userFrom(r.Context())
	conversationID := strings.TrimSpace(chi.URLParam(r, "id"))
	if _, err := uuid.Parse(conversationID); err != nil {
		writeError(w, http.StatusNotFound, "not_found", "Conversation not found")
		return
	}
	team, err := s.teamDB(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
		return
	}
	if !isParticipant(r.Context(), team, conversationID, userID) {
		writeError(w, http.StatusForbidden, "forbidden", "You are not a participant in this conversation")
		return
	}
	rows, err := team.App.Query(r.Context(), `SELECT id::text, conversation_id::text, sender_id::text, body, created_at
		FROM messages WHERE conversation_id = $1 ORDER BY created_at ASC LIMIT 200`, conversationID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
		return
	}
	defer rows.Close()
	messages := make([]messageJSON, 0)
	for rows.Next() {
		var message messageJSON
		if err := rows.Scan(&message.ID, &message.ConversationID, &message.SenderID, &message.Body, &message.CreatedAt); err != nil {
			writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
			return
		}
		messages = append(messages, message)
	}
	writeJSON(w, http.StatusOK, map[string]any{"messages": messages})
}

func (s *Server) handleSendMessage(w http.ResponseWriter, r *http.Request) {
	userID, _ := userFrom(r.Context())
	conversationID := strings.TrimSpace(chi.URLParam(r, "id"))
	if _, err := uuid.Parse(conversationID); err != nil {
		writeError(w, http.StatusNotFound, "not_found", "Conversation not found")
		return
	}
	var request sendMessageRequest
	if !decodeJSON(w, r, &request) {
		return
	}
	body := strings.TrimSpace(request.Body)
	if body == "" || len(body) > 1000 {
		writeError(w, http.StatusBadRequest, "invalid_request", "Message body must be 1..1000 characters")
		return
	}
	team, err := s.teamDB(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
		return
	}
	if !isParticipant(r.Context(), team, conversationID, userID) {
		writeError(w, http.StatusForbidden, "forbidden", "You are not a participant in this conversation")
		return
	}
	messageID := uuid.New()
	createdAt := time.Now().UTC()
	if _, err := team.App.Exec(r.Context(), `INSERT INTO messages (id, conversation_id, sender_id, body, created_at)
		VALUES ($1, $2, $3, $4, $5)`, messageID, conversationID, userID, body, createdAt); err != nil {
		writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"message": messageJSON{
		ID:             messageID.String(),
		ConversationID: conversationID,
		SenderID:       userID,
		Body:           body,
		CreatedAt:      createdAt,
	}})
}

func isParticipant(ctx context.Context, team *db.Team, conversationID, userID string) bool {
	var exists bool
	err := team.App.QueryRow(ctx, `SELECT EXISTS(
		SELECT 1 FROM conversation_participants WHERE conversation_id = $1 AND user_id = $2
	)`, conversationID, userID).Scan(&exists)
	return err == nil && exists
}
