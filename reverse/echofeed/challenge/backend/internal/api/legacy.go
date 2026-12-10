package api

import (
	"fmt"
	"net/http"
)

type legacyDirectoryItem struct {
	AccountUUID string `json:"account_uuid"`
	DisplayName string `json:"display_name"`
}

func (s *Server) handleLegacyDirectory(w http.ResponseWriter, r *http.Request) {
	filter := r.URL.Query().Get("filter")
	if len([]byte(filter)) > 1024 {
		writeError(w, http.StatusBadRequest, "invalid_request", "Request could not be processed")
		return
	}
	empty := map[string]any{"items": []legacyDirectoryItem{}}
	if filter == "" {
		writeJSON(w, http.StatusOK, empty)
		return
	}
	team, err := s.teamDB(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "server_error", "Request could not be processed")
		return
	}

	// INTENTIONAL VULNERABILITY: the legacy directory filter is concatenated.
	// The query runs on the per-team legacy_reader pool, which only has SELECT
	// on legacy_migration_records in that team's database.
	query := fmt.Sprintf(`SELECT account_uuid::text, display_name
		FROM legacy_migration_records
		WHERE display_name ILIKE '%%%s%%'
		ORDER BY display_name
		LIMIT 5`, filter)

	rows, err := team.Legacy.Query(r.Context(), query)
	if err != nil {
		// Do not surface SQL, table or schema diagnostics. A malformed
		// predicate is indistinguishable from a false predicate.
		writeJSON(w, http.StatusOK, empty)
		return
	}
	defer rows.Close()

	items := make([]legacyDirectoryItem, 0)
	for rows.Next() {
		var item legacyDirectoryItem
		if err := rows.Scan(&item.AccountUUID, &item.DisplayName); err != nil {
			writeJSON(w, http.StatusOK, empty)
			return
		}
		items = append(items, item)
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}
