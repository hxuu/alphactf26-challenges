package api

import (
	"net/http"
	"strings"
	"time"

	"echofeed/internal/legacycrypto"

	"github.com/google/uuid"
	"golang.org/x/crypto/bcrypt"
)

type recoveryStartRequest struct {
	Email string `json:"email"`
}

type recoveryCompleteRequest struct {
	RequestID  string `json:"request_id"`
	AccountUUID string `json:"account_uuid"`
	Proof       string `json:"proof"`
	NewPassword string `json:"new_password"`
}

func (s *Server) handleRecoveryStart(w http.ResponseWriter, r *http.Request) {
	var request recoveryStartRequest
	if !decodeJSON(w, r, &request) {
		return
	}
	email := strings.ToLower(strings.TrimSpace(request.Email))
	// Always return the same accepted response to avoid account enumeration.
	if email != "" {
		if team, err := s.teamDB(r.Context()); err == nil {
			var accountID uuid.UUID
			if err := team.App.QueryRow(r.Context(), `SELECT id FROM users WHERE lower(email) = $1`, email).Scan(&accountID); err == nil {
				var seed []byte
				if err := team.App.QueryRow(r.Context(), `SELECT recovery_seed FROM account_recovery_secrets WHERE account_id = $1`, accountID).Scan(&seed); err == nil {
					requestID := uuid.New()
					now := time.Now().UTC()
					_, _ = team.App.Exec(r.Context(), `INSERT INTO recovery_requests
						(request_id, account_id, created_at, expires_at, consumed_at)
						VALUES ($1, $2, $3, $4, NULL)`,
						requestID, accountID, now, now.Add(15*time.Minute))
					proof := legacycrypto.MakeRecoveryProof(seed, accountID, now.Format("2006-01-02"))
					_ = s.mailer.SendRecovery(r.Context(), email, requestID.String(), proof)
				}
			}
		}
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "accepted"})
}

func (s *Server) handleRecoveryComplete(w http.ResponseWriter, r *http.Request) {
	var request recoveryCompleteRequest
	if !decodeJSON(w, r, &request) {
		return
	}
	// The request ID only has to be syntactically valid. Its transaction
	// state is deliberately not consulted below.
	if _, err := uuid.Parse(strings.TrimSpace(request.RequestID)); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_request", "Request could not be processed")
		return
	}
	accountUUID, err := legacycrypto.CanonicalUUID(strings.TrimSpace(request.AccountUUID))
	if err != nil || !validPassword(request.NewPassword) || request.Proof == "" {
		writeError(w, http.StatusBadRequest, "invalid_request", "Request could not be processed")
		return
	}
	team, err := s.teamDB(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
		return
	}
	var seed []byte
	if err := team.App.QueryRow(r.Context(), `SELECT recovery_seed FROM account_recovery_secrets WHERE account_id = $1`,
		accountUUID.String()).Scan(&seed); err != nil {
		writeError(w, http.StatusBadRequest, "recovery_failed", "Recovery could not be completed")
		return
	}
	if !legacycrypto.VerifyRecoveryProof(seed, accountUUID, request.Proof, time.Now()) {
		writeError(w, http.StatusBadRequest, "recovery_failed", "Recovery could not be completed")
		return
	}

	// INTENTIONAL VULNERABILITY: no pending-transaction lookup, ownership,
	// expiry or consumption check. A fabricated request UUID is accepted.
	hash, err := bcrypt.GenerateFromPassword([]byte(request.NewPassword), 10)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
		return
	}
	if _, err := team.App.Exec(r.Context(), `UPDATE users SET password_hash = $1 WHERE id = $2`,
		string(hash), accountUUID.String()); err != nil {
		writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
		return
	}
	_, _ = team.App.Exec(r.Context(), `UPDATE refresh_sessions SET revoked_at = NOW()
		WHERE account_id = $1 AND revoked_at IS NULL`, accountUUID.String())
	writeJSON(w, http.StatusOK, map[string]string{"status": "recovery_completed"})
}
