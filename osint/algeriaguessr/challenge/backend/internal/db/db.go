// Package db owns the PostgreSQL pool, embedded migrations and team seeding.
package db

import (
	"context"
	_ "embed"
	"fmt"
	"time"

	"algeriaguessr/internal/platform"

	"github.com/jackc/pgx/v5/pgxpool"
)

//go:embed schema.sql
var schemaSQL string

const migrationVersion = "v2.0-ffa"

// Open creates a pool and waits for PostgreSQL to accept connections.
func Open(ctx context.Context, dsn string, maxConns int32) (*pgxpool.Pool, error) {
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		return nil, fmt.Errorf("parse DATABASE_URL: %w", err)
	}
	if maxConns > 0 {
		cfg.MaxConns = maxConns
	}
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return nil, err
	}

	var lastErr error
	for attempt := 1; attempt <= 45; attempt++ {
		pingCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
		lastErr = pool.Ping(pingCtx)
		cancel()
		if lastErr == nil {
			return pool, nil
		}
		select {
		case <-ctx.Done():
			pool.Close()
			return nil, ctx.Err()
		case <-time.After(time.Second):
		}
	}
	pool.Close()
	return nil, fmt.Errorf("postgres not ready after 45s: %w", lastErr)
}

// Migrate applies the frozen schema exactly once, guarded by a PostgreSQL
// advisory lock so two app replicas can boot safely.
func Migrate(ctx context.Context, pool *pgxpool.Pool) error {
	conn, err := pool.Acquire(ctx)
	if err != nil {
		return err
	}
	defer conn.Release()

	if _, err := conn.Exec(ctx, "SELECT pg_advisory_lock(47110815)"); err != nil {
		return fmt.Errorf("advisory lock: %w", err)
	}
	defer func() {
		_, _ = conn.Exec(context.Background(), "SELECT pg_advisory_unlock(47110815)")
	}()

	if _, err := conn.Exec(ctx, `CREATE TABLE IF NOT EXISTS schema_migrations (
		version TEXT PRIMARY KEY,
		applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
	)`); err != nil {
		return err
	}
	var count int
	if err := conn.QueryRow(ctx, `SELECT COUNT(*) FROM schema_migrations WHERE version = $1`, migrationVersion).Scan(&count); err != nil {
		return err
	}
	if count > 0 {
		if err := ensureGlobalGeography(ctx, conn); err != nil {
			return err
		}
		return nil
	}

	if _, err := conn.Exec(ctx, "BEGIN"); err != nil {
		return err
	}
	// PgConn.Exec speaks the simple protocol and therefore accepts the frozen
	// multi-statement schema file verbatim.
	results := conn.Conn().PgConn().Exec(ctx, schemaSQL)
	if _, err := results.ReadAll(); err != nil {
		_, _ = conn.Exec(context.Background(), "ROLLBACK")
		return fmt.Errorf("apply schema: %w", err)
	}
	if err := ensureGlobalGeography(ctx, conn); err != nil {
		_, _ = conn.Exec(context.Background(), "ROLLBACK")
		return err
	}
	if _, err := conn.Exec(ctx, `INSERT INTO schema_migrations (version) VALUES ($1)`, migrationVersion); err != nil {
		_, _ = conn.Exec(context.Background(), "ROLLBACK")
		return err
	}
	if _, err := conn.Exec(ctx, "COMMIT"); err != nil {
		return err
	}
	return nil
}

// ensureGlobalGeography widens the frozen Algeria-era image constraints to a
// worldwide model. The schema file is immutable; this idempotent migration runs
// on every boot so both fresh and existing databases accept world coordinates,
// ISO numeric country codes and continent names.
func ensureGlobalGeography(ctx context.Context, conn *pgxpool.Conn) error {
	statements := []string{
		`ALTER TABLE images DROP CONSTRAINT IF EXISTS images_true_lat_check`,
		`ALTER TABLE images ADD CONSTRAINT images_true_lat_check CHECK (true_lat BETWEEN -90 AND 90)`,
		`ALTER TABLE images DROP CONSTRAINT IF EXISTS images_true_lng_check`,
		`ALTER TABLE images ADD CONSTRAINT images_true_lng_check CHECK (true_lng BETWEEN -180 AND 180)`,
		`ALTER TABLE images DROP CONSTRAINT IF EXISTS images_wilaya_check`,
		`ALTER TABLE images ADD CONSTRAINT images_wilaya_check CHECK (wilaya BETWEEN 1 AND 999)`,
		`ALTER TABLE images DROP CONSTRAINT IF EXISTS images_region_check`,
		`ALTER TABLE images ADD CONSTRAINT images_region_check CHECK (region IN (
			'Europe', 'Africa', 'Americas', 'Asia', 'Oceania',
			'north', 'highlands', 'kabylie', 'constantine_area',
			'oran_area', 'south', 'deep_sahara'
		))`,
	}
	for _, stmt := range statements {
		if _, err := conn.Exec(ctx, stmt); err != nil {
			return fmt.Errorf("global geography migration: %w", err)
		}
	}
	return nil
}

// SeedTeams upserts the platform's teams without ever overwriting live points.
func SeedTeams(ctx context.Context, pool *pgxpool.Pool, teams []platform.TeamIdentity) error {
	if len(teams) == 0 {
		return nil
	}
	tx, err := pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	for _, t := range teams {
		if t.TeamID == "" || t.Name == "" {
			continue
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO teams (id, name) VALUES ($1, $2)
			ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name
			WHERE teams.name <> EXCLUDED.name`, t.TeamID, t.Name); err != nil {
			return fmt.Errorf("seed team %s: %w", t.TeamID, err)
		}
	}
	return tx.Commit(ctx)
}

// RecoverLiveSessions pauses any session that was live when the process died.
func RecoverLiveSessions(ctx context.Context, pool *pgxpool.Pool) (int64, error) {
	tag, err := pool.Exec(ctx, `UPDATE sessions SET state = 'PAUSED'
		WHERE state IN ('COUNTDOWN', 'ROUND_ACTIVE', 'ROUND_REVEAL')`)
	if err != nil {
		return 0, err
	}
	return tag.RowsAffected(), nil
}
