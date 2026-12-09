// Package anticheat implements the review-only on-site fairness evaluators.
// Flags are evidence rows in anti_cheat_flags; nothing here ever punishes a
// team automatically.
package anticheat

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"math"
	"sort"
	"time"

	"algeriaguessr/internal/config"
	"algeriaguessr/internal/rules"

	"github.com/jackc/pgx/v5/pgxpool"
)

// Config mirrors the singleton game_config.anticheat_config JSON.
type Config struct {
	SameNetworkEnabled bool    `json:"same_network_enabled"`
	ClusterMaxDistKm   float64 `json:"cluster_max_dist_km"`
	ClusterMinErrKm    float64 `json:"cluster_min_err_km"`
	FastSubmitS        int     `json:"fast_submit_s"`
	FastSubmitMaxKm    float64 `json:"fast_submit_max_km"`
}

// DefaultConfig is used if game_config is unreadable (schema default).
func DefaultConfig() Config {
	return Config{
		SameNetworkEnabled: false,
		ClusterMaxDistKm:   config.ClusterFlagMaxDistKm,
		ClusterMinErrKm:    config.ClusterFlagMinErrKm,
		FastSubmitS:        config.FastSubmitFlagS,
		FastSubmitMaxKm:    config.FastSubmitFlagMaxKm,
	}
}

// Evaluator reads team round results and writes review flags.
type Evaluator struct {
	pool   *pgxpool.Pool
	logger *slog.Logger
	now    func() time.Time
}

func New(pool *pgxpool.Pool, logger *slog.Logger) *Evaluator {
	if logger == nil {
		logger = slog.Default()
	}
	return &Evaluator{pool: pool, logger: logger, now: time.Now}
}

// LoadConfig reads the singleton game_config row.
func (e *Evaluator) LoadConfig(ctx context.Context) (Config, error) {
	cfg := DefaultConfig()
	var raw []byte
	if err := e.pool.QueryRow(ctx, `SELECT anticheat_config FROM game_config WHERE id = 1`).Scan(&raw); err != nil {
		return cfg, err
	}
	if err := json.Unmarshal(raw, &cfg); err != nil {
		return DefaultConfig(), err
	}
	if cfg.ClusterMaxDistKm <= 0 {
		cfg.ClusterMaxDistKm = config.ClusterFlagMaxDistKm
	}
	if cfg.ClusterMinErrKm <= 0 {
		cfg.ClusterMinErrKm = config.ClusterFlagMinErrKm
	}
	if cfg.FastSubmitS <= 0 {
		cfg.FastSubmitS = config.FastSubmitFlagS
	}
	if cfg.FastSubmitMaxKm <= 0 {
		cfg.FastSubmitMaxKm = config.FastSubmitFlagMaxKm
	}
	return cfg, nil
}

// Submission is one team's scored round, as computed at reveal.
type Submission struct {
	TeamID        string
	Team          string
	Submitted     bool
	AutoSubmitted bool
	Lat           float64
	Lng           float64
	Year          int
	DistanceKm    float64
	SubmittedAt   time.Time
}

// RoundContext is everything the evaluator needs at ROUND_REVEAL.
type RoundContext struct {
	SessionID string
	Round     int
	TruthLat  float64
	TruthLng  float64
	TruthYear int
	GoAt      time.Time
	Subs      []Submission
}

// EvaluateRound runs the per-round cluster and speed checks.
func (e *Evaluator) EvaluateRound(ctx context.Context, rc RoundContext) error {
	cfg, err := e.LoadConfig(ctx)
	if err != nil {
		e.logger.Warn("anticheat config", "err", err)
	}
	roundNum := rc.Round
	var evalErr error
	for i := 0; i < len(rc.Subs); i++ {
		a := rc.Subs[i]
		if !a.Submitted {
			continue
		}
		// Suspiciously fast & accurate.
		if !a.AutoSubmitted && !rc.GoAt.IsZero() && a.DistanceKm < cfg.FastSubmitMaxKm {
			if !a.SubmittedAt.IsZero() && a.SubmittedAt.Sub(rc.GoAt) <= time.Duration(cfg.FastSubmitS)*time.Second {
				ev := map[string]any{
					"submit_after_ms": a.SubmittedAt.Sub(rc.GoAt).Milliseconds(),
					"distance_km":     round3(a.DistanceKm),
					"threshold_s":     cfg.FastSubmitS,
					"threshold_km":    cfg.FastSubmitMaxKm,
				}
				if err := e.insertFlag(ctx, rc.SessionID, &roundNum, a.TeamID, "suspiciously_fast", ev, ""); err != nil {
					evalErr = err
				}
			}
		}
		if a.DistanceKm <= cfg.ClusterMinErrKm {
			continue
		}
		for j := i + 1; j < len(rc.Subs); j++ {
			b := rc.Subs[j]
			if !b.Submitted || b.DistanceKm <= cfg.ClusterMinErrKm {
				continue
			}
			d := rules.HaversineKm(a.Lat, a.Lng, b.Lat, b.Lng)
			if d > cfg.ClusterMaxDistKm {
				continue
			}
			evA := map[string]any{
				"peer_team_id":         b.TeamID,
				"peer_team":            b.Team,
				"guess_distance_km":    round3(d),
				"your_error_km":        round3(a.DistanceKm),
				"peer_error_km":        round3(b.DistanceKm),
				"threshold_max_km":     cfg.ClusterMaxDistKm,
				"threshold_min_err_km": cfg.ClusterMinErrKm,
			}
			evB := map[string]any{
				"peer_team_id":         a.TeamID,
				"peer_team":            a.Team,
				"guess_distance_km":    round3(d),
				"your_error_km":        round3(b.DistanceKm),
				"peer_error_km":        round3(a.DistanceKm),
				"threshold_max_km":     cfg.ClusterMaxDistKm,
				"threshold_min_err_km": cfg.ClusterMinErrKm,
			}
			if err := e.insertFlag(ctx, rc.SessionID, &roundNum, a.TeamID, "wrong_guess_cluster", evA, b.TeamID); err != nil {
				evalErr = err
			}
			if err := e.insertFlag(ctx, rc.SessionID, &roundNum, b.TeamID, "wrong_guess_cluster", evB, a.TeamID); err != nil {
				evalErr = err
			}
		}
	}
	return evalErr
}

// EvaluateSessionOutliers runs the median-distance statistical outlier check
// over every completed round of a session.
func (e *Evaluator) EvaluateSessionOutliers(ctx context.Context, sessionID string) error {
	rows, err := e.pool.Query(ctx, `
		SELECT rs.team_id, rs.distance_km
		FROM round_submissions rs
		JOIN session_rounds sr ON sr.session_id = rs.session_id AND sr.round_num = rs.round_num
		WHERE rs.session_id = $1 AND rs.submitted AND NOT sr.voided AND rs.distance_km IS NOT NULL`,
		sessionID)
	if err != nil {
		return err
	}
	defer rows.Close()
	byTeam := map[string][]float64{}
	for rows.Next() {
		var teamID string
		var d float64
		if err := rows.Scan(&teamID, &d); err != nil {
			return err
		}
		byTeam[teamID] = append(byTeam[teamID], d)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	type stat struct {
		teamID string
		median float64
		count  int
	}
	var eligible []stat
	for teamID, ds := range byTeam {
		if len(ds) < 8 {
			continue
		}
		eligible = append(eligible, stat{teamID: teamID, median: median(ds), count: len(ds)})
	}
	if len(eligible) < 4 {
		return nil
	}
	medians := make([]float64, len(eligible))
	for i, s := range eligible {
		medians[i] = s.median
	}
	overall := median(medians)
	if overall <= 0 {
		return nil
	}
	var evalErr error
	for _, s := range eligible {
		if s.median >= 0.5*overall {
			continue
		}
		ev := map[string]any{
			"team_median_km":     round3(s.median),
			"eligible_median_km": round3(overall),
			"submitted_rounds":   s.count,
			"teams_considered":   len(eligible),
		}
		if err := e.insertFlag(ctx, sessionID, nil, s.teamID, "statistical_outlier", ev, ""); err != nil {
			evalErr = err
		}
	}
	return evalErr
}

// EvaluateSameNetwork audits shared IPs. It is OFF by default and only logs
// events; when enabled it records review flags.
func (e *Evaluator) EvaluateSameNetwork(ctx context.Context, sessionID string) error {
	cfg, err := e.LoadConfig(ctx)
	if err != nil {
		return err
	}
	if !cfg.SameNetworkEnabled {
		return nil
	}
	rows, err := e.pool.Query(ctx, `
		SELECT DISTINCT e.team_id::text, host(e.ip)
		FROM events e
		JOIN sessions s ON s.id = $1::uuid
		WHERE e.type = 'ws_connect' AND e.team_id IS NOT NULL AND e.ip IS NOT NULL
		  AND e.server_ts >= COALESCE(s.created_at, NOW()) - INTERVAL '6 hours'
		  AND e.server_ts <= COALESCE(s.ended_at, NOW() + INTERVAL '1 hour')`,
		sessionID)
	if err != nil {
		return err
	}
	defer rows.Close()
	byIP := map[string][]string{}
	for rows.Next() {
		var teamID, ip string
		if err := rows.Scan(&teamID, &ip); err != nil {
			return err
		}
		byIP[ip] = append(byIP[ip], teamID)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	var evalErr error
	for ip, teams := range byIP {
		if len(teams) < 2 {
			continue
		}
		for _, teamID := range teams {
			ev := map[string]any{"ip": ip, "teams": teams}
			if err := e.insertFlag(ctx, sessionID, nil, teamID, "same_network", ev, ""); err != nil {
				evalErr = err
			}
		}
	}
	return evalErr
}

// RecordImageAccessAnomaly stores an image-access review flag for a team.
func (e *Evaluator) RecordImageAccessAnomaly(ctx context.Context, sessionID, teamID, clientID, reason string, detail map[string]any) {
	if teamID == "" {
		return
	}
	ev := map[string]any{"reason": reason, "client_id": clientID}
	for k, v := range detail {
		ev[k] = v
	}
	if err := e.insertFlag(ctx, sessionID, nil, teamID, "image_access_anomaly", ev, ""); err != nil {
		e.logger.Warn("record image anomaly", "err", err, "team", teamID, "reason", reason)
	}
}

func (e *Evaluator) insertFlag(ctx context.Context, sessionID string, round *int, teamID, flagType string, evidence map[string]any, peerTeam string) error {
	raw, err := json.Marshal(evidence)
	if err != nil {
		return err
	}
	_, err = e.pool.Exec(ctx, `
		INSERT INTO anti_cheat_flags (session_id, round_num, team_id, flag_type, evidence)
		SELECT $1, $2, $3, $4, $5::jsonb
		WHERE NOT EXISTS (
			SELECT 1 FROM anti_cheat_flags f
			WHERE f.session_id IS NOT DISTINCT FROM $1::uuid
			  AND f.round_num IS NOT DISTINCT FROM $2::smallint
			  AND f.team_id = $3
			  AND f.flag_type = $4
			  AND f.evidence->>'peer_team_id' IS NOT DISTINCT FROM $6
		)`,
		nullableUUID(sessionID), round, teamID, flagType, raw, nullableString(peerTeam))
	if err != nil {
		return fmt.Errorf("insert %s flag: %w", flagType, err)
	}
	return nil
}

// Flag is one review-queue row.
type Flag struct {
	ID         int64           `json:"id"`
	SessionID  *string         `json:"session_id,omitempty"`
	Round      *int            `json:"round,omitempty"`
	TeamID     string          `json:"team_id"`
	Team       string          `json:"team"`
	FlagType   string          `json:"flag_type"`
	Evidence   json.RawMessage `json:"evidence"`
	Status     string          `json:"status"`
	ResolvedBy *string         `json:"resolved_by,omitempty"`
	Note       *string         `json:"resolved_note,omitempty"`
	CreatedAt  time.Time       `json:"created_at"`
}

// ListFlags returns the queue filtered by status (default OPEN).
func (e *Evaluator) ListFlags(ctx context.Context, status string) ([]Flag, error) {
	if status == "" {
		status = "OPEN"
	}
	rows, err := e.pool.Query(ctx, `
		SELECT f.id, f.session_id::text, f.round_num, f.team_id, COALESCE(t.name, f.team_id),
		       f.flag_type, f.evidence, f.status, f.resolved_by, f.resolved_note, f.created_at
		FROM anti_cheat_flags f
		LEFT JOIN teams t ON t.id = f.team_id
		WHERE ($1 = '' OR f.status = $1)
		ORDER BY f.created_at DESC, f.id DESC
		LIMIT 500`, status)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]Flag, 0)
	for rows.Next() {
		var f Flag
		var ev []byte
		if err := rows.Scan(&f.ID, &f.SessionID, &f.Round, &f.TeamID, &f.Team, &f.FlagType, &ev, &f.Status, &f.ResolvedBy, &f.Note, &f.CreatedAt); err != nil {
			return nil, err
		}
		f.Evidence = ev
		out = append(out, f)
	}
	return out, rows.Err()
}

// ResolveFlag closes a flag as DISMISSED or ACTIONED.
func (e *Evaluator) ResolveFlag(ctx context.Context, id int64, status, adminID, note string) error {
	if status != "DISMISSED" && status != "ACTIONED" {
		return fmt.Errorf("status must be DISMISSED or ACTIONED")
	}
	if note == "" {
		return fmt.Errorf("note is required")
	}
	tag, err := e.pool.Exec(ctx, `
		UPDATE anti_cheat_flags
		SET status = $1, resolved_by = $2, resolved_note = $3, resolved_at = NOW()
		WHERE id = $4 AND status = 'OPEN'`, status, adminID, note, id)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return fmt.Errorf("flag not found or already resolved")
	}
	return nil
}

func median(vs []float64) float64 {
	if len(vs) == 0 {
		return 0
	}
	cp := make([]float64, len(vs))
	copy(cp, vs)
	sort.Float64s(cp)
	n := len(cp)
	if n%2 == 1 {
		return cp[n/2]
	}
	return (cp[n/2-1] + cp[n/2]) / 2
}

func round3(v float64) float64 { return math.Round(v*1000) / 1000 }

func nullableUUID(s string) any {
	if s == "" {
		return nil
	}
	return s
}

func nullableString(s string) any {
	if s == "" {
		return nil
	}
	return s
}
