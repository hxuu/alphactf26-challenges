package ledger

import (
	"context"
	"errors"
	"fmt"

	"algeriaguessr/internal/config"
	"algeriaguessr/internal/rules"

	"github.com/jackc/pgx/v5"
)

// VoidSession cancels a session. For a completed session it writes idempotent
// compensating void_reversal rows; for a live/draft session it only transitions
// the state. The engine broadcasts session_voided.
func (l *Ledger) VoidSession(ctx context.Context, sessionID, adminID, reason string) error {
	tx, err := l.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	var state string
	err = tx.QueryRow(ctx, `SELECT state FROM sessions WHERE id = $1::uuid FOR UPDATE`, sessionID).Scan(&state)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrSessionNotFound
	}
	if err != nil {
		return err
	}
	if state == "VOIDED" {
		return ErrAlreadyVoided
	}

	if state == "SESSION_COMPLETE" {
		rows, err := tx.Query(ctx, `SELECT team_id, delta, after_pts FROM points_ledger
			WHERE session_id = $1::uuid AND kind = 'session_score' ORDER BY team_id ASC`, sessionID)
		if err != nil {
			return err
		}
		type award struct {
			teamID string
			delta  int
			after  int
		}
		var awards []award
		for rows.Next() {
			var a award
			if err := rows.Scan(&a.teamID, &a.delta, &a.after); err != nil {
				rows.Close()
				return err
			}
			awards = append(awards, a)
		}
		if err := rows.Err(); err != nil {
			rows.Close()
			return err
		}
		rows.Close()

		t2ByTeam, err := sessionT2(ctx, tx, sessionID)
		if err != nil {
			return err
		}

		// Lock every team row in ascending id order before mutating points.
		teamRows, err := tx.Query(ctx, `SELECT id, points, status FROM teams ORDER BY id ASC FOR UPDATE`)
		if err != nil {
			return err
		}
		type teamState struct {
			points int
			status string
		}
		teams := map[string]teamState{}
		for teamRows.Next() {
			var id, status string
			var points int
			if err := teamRows.Scan(&id, &points, &status); err != nil {
				teamRows.Close()
				return err
			}
			teams[id] = teamState{points: points, status: status}
		}
		if err := teamRows.Err(); err != nil {
			teamRows.Close()
			return err
		}
		teamRows.Close()

		for _, a := range awards {
			st, ok := teams[a.teamID]
			if !ok {
				continue
			}
			after := rules.ClampInt(st.points-a.delta, 0, config.TeamScoreCap)
			res, err := tx.Exec(ctx, `
				INSERT INTO points_ledger (team_id, kind, delta, before_pts, after_pts, session_id, admin_id, reason)
				VALUES ($1, 'void_reversal', $2, $3, $4, $5::uuid, $6, $7)
				ON CONFLICT (session_id, team_id) WHERE kind = 'void_reversal' DO NOTHING`,
				a.teamID, after-st.points, st.points, after, sessionID, adminID, reason)
			if err != nil {
				return fmt.Errorf("insert void reversal: %w", err)
			}
			if res.RowsAffected() == 0 {
				continue
			}
			if _, err := tx.Exec(ctx, `UPDATE teams SET points = $2,
					total_game_t2 = GREATEST(0, total_game_t2 - $3),
					points_reached_at = CASE WHEN $2 <> points THEN NOW() ELSE points_reached_at END
				WHERE id = $1`, a.teamID, after, t2ByTeam[a.teamID]); err != nil {
				return err
			}
			target := after
			if st.status == "DISQUALIFIED" {
				target = 0
			}
			if err := Enqueue(ctx, tx, a.teamID, target); err != nil {
				return err
			}
		}
	}

	if _, err := tx.Exec(ctx, `UPDATE sessions SET state = 'VOIDED', void_reason = $2, ended_at = COALESCE(ended_at, NOW()) WHERE id = $1::uuid`,
		sessionID, reason); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// VoidRoundRetroactive marks a round void after SESSION_COMPLETE and
// re-derives every team's session CTF points against the reduced max_possible.
// It is idempotent: voiding an already-voided round is a no-op.
func (l *Ledger) VoidRoundRetroactive(ctx context.Context, sessionID string, round int, adminID, reason string) error {
	tx, err := l.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	var state string
	var budget int
	err = tx.QueryRow(ctx, `SELECT state, ctf_budget FROM sessions WHERE id = $1::uuid FOR UPDATE`, sessionID).Scan(&state, &budget)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrSessionNotFound
	}
	if err != nil {
		return err
	}
	if state != "SESSION_COMPLETE" {
		return ErrNotComplete
	}
	var k int
	var voided bool
	err = tx.QueryRow(ctx, `SELECT k_mult, voided FROM session_rounds WHERE session_id = $1::uuid AND round_num = $2`,
		sessionID, round).Scan(&k, &voided)
	if errors.Is(err, pgx.ErrNoRows) {
		return fmt.Errorf("round %d not found", round)
	}
	if err != nil {
		return err
	}
	if voided {
		return nil
	}

	rounds, err := loadRounds(ctx, tx, sessionID)
	if err != nil {
		return err
	}
	oldWeights := toWeights(rounds)
	newWeights := make([]rules.RoundWeight, len(oldWeights))
	copy(newWeights, oldWeights)
	for i := range newWeights {
		if newWeights[i].Round == round {
			newWeights[i].Voided = true
		}
	}
	oldMax := rules.MaxPossibleT2(oldWeights)
	newMax := rules.MaxPossibleT2(newWeights)

	subs, err := loadSubmissions(ctx, tx, sessionID)
	if err != nil {
		return err
	}
	t2ByTeamRound := map[string]map[int]int{}
	for _, s := range subs {
		if t2ByTeamRound[s.TeamID] == nil {
			t2ByTeamRound[s.TeamID] = map[int]int{}
		}
		t2ByTeamRound[s.TeamID][s.Round] = s.T2
	}

	teamRows, err := tx.Query(ctx, `SELECT id, name, points, total_game_t2, status FROM teams ORDER BY id ASC FOR UPDATE`)
	if err != nil {
		return err
	}
	type teamState struct {
		name   string
		points int
		total  int
		status string
	}
	teams := map[string]teamState{}
	var order []string
	for teamRows.Next() {
		var id string
		var st teamState
		if err := teamRows.Scan(&id, &st.name, &st.points, &st.total, &st.status); err != nil {
			teamRows.Close()
			return err
		}
		teams[id] = st
		order = append(order, id)
	}
	if err := teamRows.Err(); err != nil {
		teamRows.Close()
		return err
	}
	teamRows.Close()

	note := fmt.Sprintf("Round %d voided — session recalculated", round)
	for _, teamID := range order {
		st := teams[teamID]
		roundT2 := t2ByTeamRound[teamID][round]
		oldT2 := rules.TeamT2(oldWeights, t2ByTeamRound[teamID])
		newT2 := oldT2 - roundT2
		oldCTF := rules.SessionCTFPts(budget, oldT2, oldMax)
		newCTF := rules.SessionCTFPts(budget, newT2, newMax)
		delta := newCTF - oldCTF
		after := rules.ClampInt(st.points+delta, 0, config.TeamScoreCap)

		if actual := after - st.points; actual != 0 {
			if _, err := tx.Exec(ctx, `
				INSERT INTO points_ledger (team_id, kind, delta, before_pts, after_pts, session_id, admin_id, reason)
				VALUES ($1, 'admin_adjust', $2, $3, $4, $5::uuid, $6, $7)`,
				teamID, actual, st.points, after, sessionID, adminID, note); err != nil {
				return fmt.Errorf("insert recalculation row: %w", err)
			}
		}
		if _, err := tx.Exec(ctx, `UPDATE teams SET points = $2,
				total_game_t2 = GREATEST(0, total_game_t2 - $3),
				points_reached_at = CASE WHEN $2 <> points THEN NOW() ELSE points_reached_at END
			WHERE id = $1`, teamID, after, roundT2); err != nil {
			return err
		}
		target := after
		if st.status == "DISQUALIFIED" {
			target = 0
		}
		if err := Enqueue(ctx, tx, teamID, target); err != nil {
			return err
		}
	}

	if _, err := tx.Exec(ctx, `UPDATE session_rounds SET voided = TRUE, void_reason = $3
		WHERE session_id = $1::uuid AND round_num = $2`, sessionID, round, reason); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func sessionT2(ctx context.Context, tx pgx.Tx, sessionID string) (map[string]int, error) {
	rows, err := tx.Query(ctx, `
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

// Adjust changes a team's CTF points with an explicit ledger row.
func (l *Ledger) Adjust(ctx context.Context, teamID, mode string, value int, adminID, reason string) (int, int, error) {
	if mode != "set" && mode != "delta" {
		return 0, 0, fmt.Errorf("mode must be set or delta")
	}
	tx, err := l.pool.Begin(ctx)
	if err != nil {
		return 0, 0, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	var before int
	if err := tx.QueryRow(ctx, `SELECT points FROM teams WHERE id = $1 FOR UPDATE`, teamID).Scan(&before); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return 0, 0, fmt.Errorf("team not found")
		}
		return 0, 0, err
	}
	target := value
	if mode == "delta" {
		target = before + value
	}
	after := rules.ClampInt(target, 0, config.TeamScoreCap)
	delta := after - before
	kind := "admin_adjust"
	if mode == "set" {
		kind = "admin_reset"
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO points_ledger (team_id, kind, delta, before_pts, after_pts, admin_id, reason)
		VALUES ($1, $2, $3, $4, $5, $6, $7)`, teamID, kind, delta, before, after, adminID, reason); err != nil {
		return 0, 0, err
	}
	if _, err := tx.Exec(ctx, `UPDATE teams SET points = $2,
			points_reached_at = CASE WHEN $2 <> points THEN NOW() ELSE points_reached_at END
		WHERE id = $1`, teamID, after); err != nil {
		return 0, 0, err
	}
	var status string
	if err := tx.QueryRow(ctx, `SELECT status FROM teams WHERE id = $1`, teamID).Scan(&status); err != nil {
		return 0, 0, err
	}
	targetPush := after
	if status == "DISQUALIFIED" {
		targetPush = 0
	}
	if err := Enqueue(ctx, tx, teamID, targetPush); err != nil {
		return 0, 0, err
	}
	return before, after, tx.Commit(ctx)
}

// SetDQ disqualifies or restores a team. Internal points are preserved; the
// scoreboard target is 0 while disqualified.
func (l *Ledger) SetDQ(ctx context.Context, teamID string, dq bool, adminID, reason string) (int, error) {
	tx, err := l.pool.Begin(ctx)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	var points int
	if err := tx.QueryRow(ctx, `SELECT points FROM teams WHERE id = $1 FOR UPDATE`, teamID).Scan(&points); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return 0, fmt.Errorf("team not found")
		}
		return 0, err
	}
	status := "ACTIVE"
	target := points
	if dq {
		status = "DISQUALIFIED"
		target = 0
	}
	if _, err := tx.Exec(ctx, `UPDATE teams SET status = $2 WHERE id = $1`, teamID, status); err != nil {
		return 0, err
	}
	if err := Enqueue(ctx, tx, teamID, target); err != nil {
		return 0, err
	}
	return points, tx.Commit(ctx)
}

// ResyncAll enqueues every team's current score (0 for disqualified teams).
func (l *Ledger) ResyncAll(ctx context.Context) (int, error) {
	tx, err := l.pool.Begin(ctx)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	rows, err := tx.Query(ctx, `SELECT id, points, status FROM teams ORDER BY id ASC`)
	if err != nil {
		return 0, err
	}
	type row struct {
		id     string
		points int
		status string
	}
	var all []row
	for rows.Next() {
		var r row
		if err := rows.Scan(&r.id, &r.points, &r.status); err != nil {
			rows.Close()
			return 0, err
		}
		all = append(all, r)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return 0, err
	}
	rows.Close()
	for _, r := range all {
		target := r.points
		if r.status == "DISQUALIFIED" {
			target = 0
		}
		if err := Enqueue(ctx, tx, r.id, target); err != nil {
			return 0, err
		}
	}
	return len(all), tx.Commit(ctx)
}
