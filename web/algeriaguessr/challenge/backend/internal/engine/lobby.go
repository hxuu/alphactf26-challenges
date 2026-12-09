package engine

import (
	"context"
	"errors"

	"algeriaguessr/internal/protocol"

	"github.com/jackc/pgx/v5"
)

// dbSnapshot builds a snapshot for sessions without a live actor (LOBBY or a
// terminal session). It deliberately contains no truth, key or image.
func (m *Manager) dbSnapshot(ctx context.Context, sessionID string, v Viewer) (*protocol.SessionSnapshotData, error) {
	cfg, err := loadSessionConfig(ctx, m.deps.DB, sessionID)
	if err != nil {
		return nil, err
	}
	role := protocol.RoleWatcher
	switch v.Scope {
	case protocol.ScopeStage:
		role = protocol.RoleStage
	case protocol.ScopeAdmin:
		role = protocol.RoleAdmin
	}
	round := cfg.CurrentRound
	mult := 0.0
	if rc, ok := findRound(cfg.Rounds, round); ok {
		mult = rc.Multiplier
	}
	snap := &protocol.SessionSnapshotData{
		SessionID: cfg.ID, Title: cfg.Title, State: cfg.State, CTFBudget: cfg.Budget,
		Round: round, TotalRounds: len(cfg.Rounds), Multiplier: mult, Role: role,
	}
	if v.Scope == protocol.ScopeTeam {
		snap.Seat = &protocol.SeatInfo{Status: protocol.SeatVacant}
	}
	return snap, nil
}

func findRound(rounds []roundConfig, n int) (roundConfig, bool) {
	for _, r := range rounds {
		if r.Round == n {
			return r, true
		}
	}
	return roundConfig{}, false
}

// Lobby returns GET /api/lobby.
func (m *Manager) Lobby(ctx context.Context, teamID string) (*protocol.LobbyStateData, error) {
	rows, err := m.deps.DB.Query(ctx, `
		SELECT s.id::text, s.title, s.state, s.ctf_budget, COUNT(sr.round_num)
		FROM sessions s
		LEFT JOIN session_rounds sr ON sr.session_id = s.id
		WHERE s.state <> 'DRAFT'
		GROUP BY s.id, s.title, s.state, s.ctf_budget, s.created_at
		ORDER BY s.created_at ASC`)
	if err != nil {
		return nil, err
	}
	out := &protocol.LobbyStateData{Sessions: make([]protocol.SessionCard, 0)}
	for rows.Next() {
		var card protocol.SessionCard
		var state string
		if err := rows.Scan(&card.ID, &card.Title, &state, &card.CTFBudget, &card.RoundCount); err != nil {
			rows.Close()
			return nil, err
		}
		card.Status = protocol.SessionState(state)
		out.Sessions = append(out.Sessions, card)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()

	live := m.LiveSessionID()
	board, err := m.deps.Ledger.Leaderboard(ctx, live)
	if err != nil {
		return nil, err
	}
	if teamID != "" {
		for _, row := range board {
			if row.TeamID == teamID {
				pts := row.CTFPoints
				rank := row.Rank
				out.YourCTFPoints = &pts
				out.YourRank = &rank
				break
			}
		}
		// Per-session contribution for the schedule cards: the net ledger delta
		// (session settlement + retroactive recalculation + eventual reversal).
		rows, err := m.deps.DB.Query(ctx, `
			SELECT session_id::text, COALESCE(SUM(delta), 0)
			FROM points_ledger
			WHERE team_id = $1 AND session_id IS NOT NULL
			GROUP BY session_id`, teamID)
		if err != nil {
			return nil, err
		}
		perSession := map[string]int{}
		for rows.Next() {
			var sid string
			var points int
			if err := rows.Scan(&sid, &points); err != nil {
				rows.Close()
				return nil, err
			}
			perSession[sid] = points
		}
		if err := rows.Err(); err != nil {
			rows.Close()
			return nil, err
		}
		rows.Close()
		for i := range out.Sessions {
			if points, ok := perSession[out.Sessions[i].ID]; ok {
				p := points
				out.Sessions[i].YourSessionCTFPts = &p
			}
		}
	}
	if live != "" {
		id := live
		out.ActiveSessionID = &id
	}
	return out, nil
}

// Leaderboard exposes the board with optional live session enrichment.
func (m *Manager) Leaderboard(ctx context.Context, sessionID string) ([]protocol.LeaderboardRow, error) {
	return m.deps.Ledger.Leaderboard(ctx, sessionID)
}

// SessionState loads the persisted state for admin endpoints.
func (m *Manager) SessionState(ctx context.Context, sessionID string) (protocol.SessionState, error) {
	var state string
	err := m.deps.DB.QueryRow(ctx, `SELECT state FROM sessions WHERE id = $1::uuid`, sessionID).Scan(&state)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrNoSession
	}
	if err != nil {
		return "", err
	}
	return protocol.SessionState(state), nil
}
