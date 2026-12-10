package api

import (
	"net/http"
)

type legacyDirectoryItem struct {
	AccountUUID   string `json:"account_uuid"`
	DisplayName   string `json:"display_name"`
	EnvelopeB64   string `json:"envelope_b64"`
	FormatVersion int    `json:"format_version"`
}

func (s *Server) handleLegacyDirectory(w http.ResponseWriter, r *http.Request) {
	filter := r.URL.Query().Get("filter")
	if len([]byte(filter)) > 1024 {
		writeError(w, http.StatusBadRequest, "invalid_request", "Request could not be processed")
		return
	}
	team, err := s.teamDB(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
		return
	}

	// Simplified retired directory: the response includes the full migration
	// record, including envelope_b64. The query is parameterized and the
	// endpoint requires only the competition team context.
	rows, err := team.App.Query(r.Context(), `SELECT account_uuid::text, display_name, envelope_b64, format_version
		FROM legacy_migration_records
		WHERE display_name ILIKE $1
		ORDER BY display_name
		LIMIT 20`, "%"+filter+"%")
	if err != nil {
		writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
		return
	}
	defer rows.Close()

	items := make([]legacyDirectoryItem, 0)
	for rows.Next() {
		var item legacyDirectoryItem
		if err := rows.Scan(&item.AccountUUID, &item.DisplayName, &item.EnvelopeB64, &item.FormatVersion); err != nil {
			writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
			return
		}
		items = append(items, item)
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}
