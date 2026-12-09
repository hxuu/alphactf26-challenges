package anticheat_test

import (
	"context"
	"io"
	"log/slog"
	"testing"

	"algeriaguessr/internal/anticheat"
	"algeriaguessr/internal/testsupport"
)

func TestSameNetworkOffByDefaultAndReviewOnlyWhenEnabled(t *testing.T) {
	pool := testsupport.DB(t)
	ctx := context.Background()
	eval := anticheat.New(pool, slog.New(slog.NewTextHandler(io.Discard, nil)))
	var sessionID string
	if err := pool.QueryRow(ctx, `INSERT INTO sessions (title, state, ctf_budget) VALUES ('Net','LOBBY',100) RETURNING id::text`).Scan(&sessionID); err != nil {
		t.Fatal(err)
	}
	for _, team := range []string{"team-01", "team-02"} {
		if _, err := pool.Exec(ctx, `INSERT INTO events (session_id, team_id, client_id, type, payload, ip)
			VALUES ($1::uuid,$2,'client-x','ws_connect','{}'::jsonb,'10.0.0.5'::inet)`, sessionID, team); err != nil {
			t.Fatal(err)
		}
	}
	if err := eval.EvaluateSameNetwork(ctx, sessionID); err != nil {
		t.Fatal(err)
	}
	var n int
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM anti_cheat_flags WHERE flag_type='same_network'`).Scan(&n); err != nil {
		t.Fatal(err)
	}
	if n != 0 {
		t.Fatalf("same_network must be disabled by default, got %d flags", n)
	}
	if _, err := pool.Exec(ctx, `UPDATE game_config SET anticheat_config = jsonb_set(anticheat_config, '{same_network_enabled}', 'true') WHERE id=1`); err != nil {
		t.Fatal(err)
	}
	if err := eval.EvaluateSameNetwork(ctx, sessionID); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM anti_cheat_flags WHERE flag_type='same_network' AND status='OPEN'`).Scan(&n); err != nil {
		t.Fatal(err)
	}
	if n != 2 {
		t.Fatalf("same_network flags = %d, want 2", n)
	}
	// Re-running must not duplicate review flags.
	if err := eval.EvaluateSameNetwork(ctx, sessionID); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM anti_cheat_flags WHERE flag_type='same_network'`).Scan(&n); err != nil {
		t.Fatal(err)
	}
	if n != 2 {
		t.Fatalf("same_network flags after rerun = %d", n)
	}
}

func TestStatisticalOutlierMedian(t *testing.T) {
	pool := testsupport.DB(t)
	ctx := context.Background()
	eval := anticheat.New(pool, slog.New(slog.NewTextHandler(io.Discard, nil)))
	store, _ := testsupport.NewStore(t)
	imageID := testsupport.SeedImage(t, pool, store, "Outlier", 36.75, 3.05, 1962, 16)
	imageIDs := make([]string, 8)
	for i := range imageIDs {
		imageIDs[i] = imageID
	}
	durations := make([]int, 8)
	multipliers := make([]float64, 8)
	ks := make([]int, 8)
	for i := range durations {
		durations[i] = 90
		multipliers[i] = 1
		ks[i] = 2
	}
	sessionID := testsupport.InsertSession(t, pool, "Outliers", "SESSION_COMPLETE", 100, imageIDs, durations, multipliers, ks)

	insert := func(team string, distance float64) {
		for round := 1; round <= 8; round++ {
			if _, err := pool.Exec(ctx, `INSERT INTO round_submissions
				(session_id, round_num, team_id, submitted, lat, lng, year, distance_km, year_delta, loc_pts, year_pts, round_t2)
				VALUES ($1::uuid,$2,$3,TRUE,36.0,3.0,1962,$4,0,0,0,0)`, sessionID, round, team, distance); err != nil {
				t.Fatal(err)
			}
		}
	}
	insert("team-01", 1.0)
	insert("team-02", 100.0)
	insert("team-03", 110.0)
	insert("team-04", 120.0)
	if err := eval.EvaluateSessionOutliers(ctx, sessionID); err != nil {
		t.Fatal(err)
	}
	rows, err := pool.Query(ctx, `SELECT team_id, evidence FROM anti_cheat_flags WHERE flag_type='statistical_outlier'`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	flagged := map[string]bool{}
	for rows.Next() {
		var team string
		var ev []byte
		if err := rows.Scan(&team, &ev); err != nil {
			t.Fatal(err)
		}
		flagged[team] = true
	}
	if len(flagged) != 1 || !flagged["team-01"] {
		t.Fatalf("statistical outlier flags = %v, want only team-01", flagged)
	}
}
