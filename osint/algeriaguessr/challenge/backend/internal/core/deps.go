package core

import (
	"log/slog"

	"algeriaguessr/internal/auth"
	"algeriaguessr/internal/platform"

	"github.com/jackc/pgx/v5/pgxpool"
)

// Deps is the shared, orchestrator-owned dependency bundle passed to every
// feature package. Feature packages may depend on core; core never depends on
// feature packages.
type Deps struct {
	Config     Config
	DB         *pgxpool.Pool
	Platform   platform.AuthProvider
	Scoreboard platform.ScoreboardPusher
	Auth       *auth.Manager
	Logger     *slog.Logger
}
