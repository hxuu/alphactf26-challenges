// Package ledger owns the append-only CTF points ledger, atomic session
// settlement, retroactive recalculation and the global leaderboard.
package ledger

import (
	"context"
	"errors"
	"fmt"
	"time"

	"algeriaguessr/internal/config"
	"algeriaguessr/internal/protocol"
	"algeriaguessr/internal/rules"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Errors returned to the admin surface.
var (
	ErrNotComplete     = errors.New("session is not SESSION_COMPLETE")
	ErrAlreadyVoided   = errors.New("session is already voided")
	ErrSessionNotFound = errors.New("session not found")
)

// Ledger writes points and reads the leaderboard.
type Ledger struct {
	pool *pgxpool.Pool
	now  func() time.Time
}

func New(pool *pgxpool.Pool) *Ledger {
	return &Ledger{pool: pool, now: time.Now}
}

// Enqueue inserts one scoreboard outbox row inside an existing transaction.
// target_points is clamped by the schema check (0..500).
func Enqueue(ctx context.Context, tx pgx.Tx, teamID string, points int) error {
	if points < 0 {
		points = 0
	}
	if points > config.TeamScoreCap {
		points = config.TeamScoreCap
	}
	_, err := tx.Exec(ctx, `INSERT INTO scoreboard_push_outbox (team_id, target_points) VALUES ($1, $2)`, teamID, points)
	return err
}

// EnqueuePool enqueues outside a transaction (force resync).
func EnqueuePool(ctx context.Context, pool *pgxpool.Pool, teamID string, points int) error {
	if points < 0 {
		points = 0
	}
	if points > config.TeamScoreCap {
		points = config.TeamScoreCap
	}
	_, err := pool.Exec(ctx, `INSERT INTO scoreboard_push_outbox (team_id, target_points) VALUES ($1, $2)`, teamID, points)
	return err
}

// TeamSettlement is the observable outcome of one team's session settlement.
type TeamSettlement struct {
	TeamID        string  `json:"team_id"`
	Team          string  `json:"team"`
	SessionT2     int     `json:"session_t2"`
	SessionScore  float64 `json:"session_score"`
	SessionCTFPts int     `json:"session_ctf_pts"`
	BeforePts     int     `json:"before_pts"`
	AfterPts      int     `json:"after_pts"`
	Delta         int     `json:"delta"`
}

// SettleResult is returned once per session.
type SettleResult struct {
	SessionID      string
	Budget         int
	MaxPossibleT2  int
	Standings      []TeamSettlement
	AlreadySettled bool
}

type roundRow struct {
	Round  int
	K      int
	Voided bool
}

type submissionRow struct {
	TeamID string
	Round  int
	T2     int
}

// SettleSession atomically converts a completed session into CTF points.
// Running it twice is a no-op for points because of the partial unique index
// on (session_id, team_id) WHERE kind = 'session_score'.
func (l *Ledger) SettleSession(ctx context.Context, sessionID string) (*SettleResult, error) {
	tx, err := l.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	var budget int
	var state string
	err = tx.QueryRow(ctx, `SELECT ctf_budget, state FROM sessions WHERE id = $1::uuid FOR UPDATE`, sessionID).
		Scan(&budget, &state)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrSessionNotFound
	}
	if err != nil {
		return nil, err
	}
	res := &SettleResult{SessionID: sessionID, Budget: budget}

	rounds, err := loadRounds(ctx, tx, sessionID)
	if err != nil {
		return nil, err
	}
	subs, err := loadSubmissions(ctx, tx, sessionID)
	if err != nil {
		return nil, err
	}
	res.MaxPossibleT2 = rules.MaxPossibleT2(toWeights(rounds))

	if state == "SESSION_COMPLETE" {
		// Already settled: rebuild standings from the ledger without writing.
		res.AlreadySettled = true
		standings, err := settledStandings(ctx, tx, sessionID, budget, rounds, subs)
		if err != nil {
			return nil, err
		}
		res.Standings = standings
		return res, tx.Commit(ctx)
	}
	if state != "ROUND_REVEAL" && state != "ROUND_ACTIVE" && state != "PAUSED" && state != "COUNTDOWN" {
		return nil, fmt.Errorf("cannot settle session in state %s", state)
	}

	t2ByTeamRound := map[string]map[int]int{}
	for _, s := range subs {
		if t2ByTeamRound[s.TeamID] == nil {
			t2ByTeamRound[s.TeamID] = map[int]int{}
		}
		t2ByTeamRound[s.TeamID][s.Round] = s.T2
	}

	type teamRow struct {
		ID      string
		Name    string
		Points  int
		TotalT2 int
		Status  string
	}
	rows, err := tx.Query(ctx, `SELECT id, name, points, total_game_t2, status FROM teams ORDER BY id ASC FOR UPDATE`)
	if err != nil {
		return nil, err
	}
	var teams []teamRow
	for rows.Next() {
		var t teamRow
		if err := rows.Scan(&t.ID, &t.Name, &t.Points, &t.TotalT2, &t.Status); err != nil {
			rows.Close()
			return nil, err
		}
		teams = append(teams, t)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()

	weights := toWeights(rounds)
	for _, t := range teams {
		if t.Status != "ACTIVE" {
			continue
		}
		teamT2 := rules.TeamT2(weights, t2ByTeamRound[t.ID])
		ctf := rules.SessionCTFPts(budget, teamT2, res.MaxPossibleT2)
		after := rules.ClampInt(t.Points+ctf, 0, config.TeamScoreCap)
		delta := after - t.Points

		tag, err := tx.Exec(ctx, `
			INSERT INTO points_ledger (team_id, kind, delta, before_pts, after_pts, session_id, reason)
			VALUES ($1, 'session_score', $2, $3, $4, $5::uuid, $6)
			ON CONFLICT (session_id, team_id) WHERE kind = 'session_score' DO NOTHING`,
			t.ID, delta, t.Points, after, sessionID, "Session completed")
		if err != nil {
			return nil, fmt.Errorf("insert session ledger row: %w", err)
		}
		if tag.RowsAffected() == 0 {
			continue
		}
		if _, err := tx.Exec(ctx, `
			UPDATE teams SET points = $2,
			                  total_game_t2 = total_game_t2 + $3,
			                  points_reached_at = CASE WHEN $2 <> points THEN NOW() ELSE points_reached_at END
			WHERE id = $1`, t.ID, after, teamT2); err != nil {
			return nil, fmt.Errorf("update team points: %w", err)
		}
		if err := Enqueue(ctx, tx, t.ID, after); err != nil {
			return nil, err
		}
		res.Standings = append(res.Standings, TeamSettlement{
			TeamID: t.ID, Team: t.Name, SessionT2: teamT2,
			SessionScore:  float64(teamT2) / 2,
			SessionCTFPts: ctf, BeforePts: t.Points, AfterPts: after, Delta: delta,
		})
	}

	if _, err := tx.Exec(ctx, `UPDATE sessions SET state = 'SESSION_COMPLETE', ended_at = NOW() WHERE id = $1::uuid`, sessionID); err != nil {
		return nil, err
	}
	// Fill standing rank by session t2.
	sortSettlements(res.Standings)
	return res, tx.Commit(ctx)
}

func sortSettlements(rows []TeamSettlement) {
	for i := 0; i < len(rows); i++ {
		for j := i + 1; j < len(rows); j++ {
			if rows[j].SessionT2 > rows[i].SessionT2 ||
				(rows[j].SessionT2 == rows[i].SessionT2 && rows[j].TeamID < rows[i].TeamID) {
				rows[i], rows[j] = rows[j], rows[i]
			}
		}
	}
}

func settledStandings(ctx context.Context, tx pgx.Tx, sessionID string, budget int, rounds []roundRow, subs []submissionRow) ([]TeamSettlement, error) {
	t2ByTeamRound := map[string]map[int]int{}
	for _, s := range subs {
		if t2ByTeamRound[s.TeamID] == nil {
			t2ByTeamRound[s.TeamID] = map[int]int{}
		}
		t2ByTeamRound[s.TeamID][s.Round] = s.T2
	}
	weights := toWeights(rounds)
	maxT2 := rules.MaxPossibleT2(weights)
	rows, err := tx.Query(ctx, `SELECT id, name, points FROM teams WHERE status = 'ACTIVE' ORDER BY id ASC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []TeamSettlement
	for rows.Next() {
		var id, name string
		var points int
		if err := rows.Scan(&id, &name, &points); err != nil {
			return nil, err
		}
		t2 := rules.TeamT2(weights, t2ByTeamRound[id])
		out = append(out, TeamSettlement{
			TeamID: id, Team: name, SessionT2: t2,
			SessionScore:  float64(t2) / 2,
			SessionCTFPts: rules.SessionCTFPts(budget, t2, maxT2),
			AfterPts:      points,
		})
	}
	sortSettlements(out)
	return out, rows.Err()
}

func loadRounds(ctx context.Context, q interface {
	Query(context.Context, string, ...any) (pgx.Rows, error)
}, sessionID string) ([]roundRow, error) {
	rows, err := q.Query(ctx, `SELECT round_num, k_mult, voided FROM session_rounds WHERE session_id = $1::uuid ORDER BY round_num ASC`, sessionID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []roundRow
	for rows.Next() {
		var r roundRow
		if err := rows.Scan(&r.Round, &r.K, &r.Voided); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

func loadSubmissions(ctx context.Context, q interface {
	Query(context.Context, string, ...any) (pgx.Rows, error)
}, sessionID string) ([]submissionRow, error) {
	rows, err := q.Query(ctx, `SELECT team_id, round_num, round_t2 FROM round_submissions WHERE session_id = $1::uuid`, sessionID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []submissionRow
	for rows.Next() {
		var s submissionRow
		if err := rows.Scan(&s.TeamID, &s.Round, &s.T2); err != nil {
			return nil, err
		}
		out = append(out, s)
	}
	return out, rows.Err()
}

func toWeights(rounds []roundRow) []rules.RoundWeight {
	out := make([]rules.RoundWeight, len(rounds))
	for i, r := range rounds {
		out[i] = rules.RoundWeight{Round: r.Round, K: r.K, Voided: r.Voided}
	}
	return out
}

// Leaderboard returns the global ordering. When sessionID is non-empty, the
// live session score and latest round delta are attached for display.
func (l *Ledger) Leaderboard(ctx context.Context, sessionID string) ([]protocol.LeaderboardRow, error) {
	rows, err := l.pool.Query(ctx, `
		SELECT id, name, points, total_game_t2, points_reached_at
		FROM teams
		WHERE status <> 'DISQUALIFIED'
		ORDER BY points DESC, total_game_t2 DESC, points_reached_at ASC, id ASC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]protocol.LeaderboardRow, 0, config.TeamCount)
	rank := 0
	for rows.Next() {
		var id, name string
		var pts, t2 int
		var reached time.Time
		if err := rows.Scan(&id, &name, &pts, &t2, &reached); err != nil {
			return nil, err
		}
		rank++
		out = append(out, protocol.LeaderboardRow{
			Rank: rank, TeamID: id, Team: name, CTFPoints: pts, TotalGameScore: float64(t2) / 2,
		})
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if sessionID != "" && len(out) > 0 {
		scores, err := l.sessionScores(ctx, sessionID)
		if err != nil {
			return nil, err
		}
		for i := range out {
			if s, ok := scores[out[i].TeamID]; ok {
				score := float64(s.totalT2) / 2
				delta := float64(s.lastT2) / 2
				out[i].SessionScore = &score
				out[i].LastRoundDelta = &delta
			}
		}
	}
	return out, nil
}

type liveSessionScore struct {
	totalT2 int
	lastT2  int
}

func (l *Ledger) sessionScores(ctx context.Context, sessionID string) (map[string]liveSessionScore, error) {
	rows, err := l.pool.Query(ctx, `
		SELECT rs.team_id, COALESCE(SUM(rs.round_t2), 0),
		       COALESCE((SELECT rs2.round_t2 FROM round_submissions rs2
		                 JOIN session_rounds sr2 ON sr2.session_id = rs2.session_id AND sr2.round_num = rs2.round_num
		                 WHERE rs2.session_id = $1::uuid AND rs2.team_id = rs.team_id AND NOT sr2.voided
		                 ORDER BY rs2.round_num DESC LIMIT 1), 0)
		FROM round_submissions rs
		JOIN session_rounds sr ON sr.session_id = rs.session_id AND sr.round_num = rs.round_num
		WHERE rs.session_id = $1::uuid AND NOT sr.voided
		GROUP BY rs.team_id`, sessionID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]liveSessionScore{}
	for rows.Next() {
		var teamID string
		var s liveSessionScore
		if err := rows.Scan(&teamID, &s.totalT2, &s.lastT2); err != nil {
			return nil, err
		}
		out[teamID] = s
	}
	return out, rows.Err()
}

// SessionT2ByTeam returns current per-team doubled totals for a session,
// excluding voided rounds (used by the engine before settlement).
func (l *Ledger) SessionT2ByTeam(ctx context.Context, sessionID string) (map[string]int, error) {
	rows, err := l.pool.Query(ctx, `
		SELECT rs.team_id, COALESCE(SUM(rs.round_t2), 0)
		FROM round_submissions rs
		JOIN session_rounds sr ON sr.session_id = rs.session_id AND sr.round_num = rs.round_num
		WHERE rs.session_id = $1::uuid AND NOT sr.voided
		GROUP BY rs.team_id`, sessionID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]int{}
	for rows.Next() {
		var team string
		var t2 int
		if err := rows.Scan(&team, &t2); err != nil {
			return nil, err
		}
		out[team] = t2
	}
	return out, rows.Err()
}
