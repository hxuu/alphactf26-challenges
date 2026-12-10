package db

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	_ "embed"
	"fmt"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

//go:embed schema.sql
var schemaSQL string

type Manager struct {
	adminDSN   string
	admin      *pgxpool.Pool
	roleSecret []byte
	rootSecret []byte
	flag       string

	mu    sync.Mutex
	teams map[string]*Team
}

type Team struct {
	ID     string
	Name   string
	DBName string
	App    *pgxpool.Pool
	Legacy *pgxpool.Pool
}

func New(ctx context.Context, adminDSN string, roleSecret, rootSecret []byte, flag string) (*Manager, error) {
	pool, err := pgxpool.New(ctx, adminDSN)
	if err != nil {
		return nil, fmt.Errorf("admin pool: %w", err)
	}
	var lastErr error
	for attempt := 1; attempt <= 45; attempt++ {
		pingCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
		lastErr = pool.Ping(pingCtx)
		cancel()
		if lastErr == nil {
			return &Manager{
				adminDSN:   adminDSN,
				admin:      pool,
				roleSecret: roleSecret,
				rootSecret: rootSecret,
				flag:       flag,
				teams:      make(map[string]*Team),
			}, nil
		}
		select {
		case <-ctx.Done():
			pool.Close()
			return nil, ctx.Err()
		case <-time.After(time.Second):
		}
	}
	pool.Close()
	return nil, fmt.Errorf("postgres not ready: %w", lastErr)
}

func (m *Manager) Close() {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, team := range m.teams {
		team.App.Close()
		team.Legacy.Close()
	}
	m.admin.Close()
}

func (m *Manager) Team(ctx context.Context, teamID, teamName string) (*Team, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if team, ok := m.teams[teamID]; ok {
		return team, nil
	}
	team, err := m.provision(ctx, teamID, teamName)
	if err != nil {
		return nil, err
	}
	m.teams[teamID] = team
	return team, nil
}

func (m *Manager) provision(ctx context.Context, teamID, teamName string) (*Team, error) {
	token := teamToken(teamID)
	dbName := "ef_" + token
	appRole := "ef_app_" + token
	legacyRole := "ef_leg_" + token
	appPassword := m.derivedPassword("app:" + teamID)
	legacyPassword := m.derivedPassword("legacy:" + teamID)

	if err := m.ensureDatabase(ctx, dbName); err != nil {
		return nil, err
	}
	if err := m.ensureRole(ctx, appRole, appPassword); err != nil {
		return nil, err
	}
	if err := m.ensureRole(ctx, legacyRole, legacyPassword); err != nil {
		return nil, err
	}

	teamAdminDSN := dsnWithDatabase(m.adminDSN, dbName)
	teamAdmin, err := pgxpool.New(ctx, teamAdminDSN)
	if err != nil {
		return nil, fmt.Errorf("team admin pool: %w", err)
	}
	defer teamAdmin.Close()

	if err := execScript(ctx, teamAdmin, schemaSQL); err != nil {
		return nil, fmt.Errorf("apply schema: %w", err)
	}
	if err := applyGrants(ctx, teamAdmin, dbName, appRole, legacyRole); err != nil {
		return nil, fmt.Errorf("grants: %w", err)
	}
	if err := seedTeam(ctx, teamAdmin, teamID, m.rootSecret, m.flag); err != nil {
		return nil, fmt.Errorf("seed: %w", err)
	}

	appPool, err := pgxpool.New(ctx, dsnWithCredentials(m.adminDSN, dbName, appRole, appPassword))
	if err != nil {
		return nil, fmt.Errorf("app pool: %w", err)
	}
	legacyPool, err := pgxpool.New(ctx, dsnWithCredentials(m.adminDSN, dbName, legacyRole, legacyPassword))
	if err != nil {
		appPool.Close()
		return nil, fmt.Errorf("legacy pool: %w", err)
	}
	return &Team{ID: teamID, Name: teamName, DBName: dbName, App: appPool, Legacy: legacyPool}, nil
}

func (m *Manager) ensureDatabase(ctx context.Context, name string) error {
	var exists bool
	if err := m.admin.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM pg_database WHERE datname = $1)`, name).Scan(&exists); err != nil {
		return err
	}
	if exists {
		return nil
	}
	quoted := pgx.Identifier{name}.Sanitize()
	if _, err := m.admin.Exec(ctx, `CREATE DATABASE `+quoted); err != nil {
		return fmt.Errorf("create database %s: %w", name, err)
	}
	return nil
}

func (m *Manager) ensureRole(ctx context.Context, name, password string) error {
	var exists bool
	if err := m.admin.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM pg_roles WHERE rolname = $1)`, name).Scan(&exists); err != nil {
		return err
	}
	quoted := pgx.Identifier{name}.Sanitize()
	if exists {
		_, err := m.admin.Exec(ctx, fmt.Sprintf(`ALTER ROLE %s WITH LOGIN PASSWORD '%s'`, quoted, password))
		return err
	}
	_, err := m.admin.Exec(ctx, fmt.Sprintf(`CREATE ROLE %s WITH LOGIN PASSWORD '%s' NOSUPERUSER NOCREATEDB NOCREATEROLE`, quoted, password))
	return err
}

func applyGrants(ctx context.Context, pool *pgxpool.Pool, dbName, appRole, legacyRole string) error {
	app := pgx.Identifier{appRole}.Sanitize()
	legacy := pgx.Identifier{legacyRole}.Sanitize()
	db := pgx.Identifier{dbName}.Sanitize()
	statements := []string{
		fmt.Sprintf(`GRANT CONNECT ON DATABASE %s TO %s, %s`, db, app, legacy),
		fmt.Sprintf(`GRANT USAGE ON SCHEMA public TO %s, %s`, app, legacy),
		fmt.Sprintf(`GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO %s`, app),
		fmt.Sprintf(`GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO %s`, app),
		fmt.Sprintf(`REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM %s`, legacy),
		fmt.Sprintf(`GRANT SELECT ON legacy_migration_records TO %s`, legacy),
	}
	for _, statement := range statements {
		if _, err := pool.Exec(ctx, statement); err != nil {
			return fmt.Errorf("%s: %w", statement, err)
		}
	}
	return nil
}

func execScript(ctx context.Context, pool *pgxpool.Pool, script string) error {
	for _, statement := range strings.Split(script, ";") {
		statement = strings.TrimSpace(statement)
		if statement == "" {
			continue
		}
		if _, err := pool.Exec(ctx, statement); err != nil {
			return fmt.Errorf("%s: %w", firstLine(statement), err)
		}
	}
	return nil
}

func firstLine(text string) string {
	if index := strings.IndexByte(text, '\n'); index >= 0 {
		return text[:index]
	}
	return text
}

func teamToken(teamID string) string {
	sum := sha256.Sum256([]byte(teamID))
	return hex.EncodeToString(sum[:8])
}

func (m *Manager) derivedPassword(label string) string {
	mac := hmac.New(sha256.New, m.roleSecret)
	mac.Write([]byte(label))
	return hex.EncodeToString(mac.Sum(nil))[:32]
}

func dsnWithDatabase(raw, database string) string {
	parsed, err := url.Parse(raw)
	if err != nil {
		return raw
	}
	parsed.Path = "/" + database
	return parsed.String()
}

func dsnWithCredentials(raw, database, user, password string) string {
	parsed, err := url.Parse(raw)
	if err != nil {
		return raw
	}
	parsed.Path = "/" + database
	parsed.User = url.UserPassword(user, password)
	return parsed.String()
}
