package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"algeriaguessr/internal/app"
	"algeriaguessr/internal/auth"
	"algeriaguessr/internal/core"
	"algeriaguessr/internal/db"
	"algeriaguessr/internal/platform"
)

func main() {
	log := slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
	slog.SetDefault(log)

	cfg, err := core.LoadConfig()
	if err != nil {
		log.Error("config", "err", err)
		os.Exit(1)
	}
	app.LogStartup(log, cfg)

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	pool, err := db.Open(ctx, cfg.Platform.DatabaseURL, cfg.DBMaxConns)
	if err != nil {
		log.Error("database", "err", err)
		os.Exit(1)
	}
	defer pool.Close()

	if err := db.Migrate(ctx, pool); err != nil {
		log.Error("migrate", "err", err)
		os.Exit(1)
	}
	if n, err := db.RecoverLiveSessions(ctx, pool); err != nil {
		log.Error("session recovery", "err", err)
	} else if n > 0 {
		log.Warn("recovered live sessions into PAUSED", "count", n)
	}

	var adapter platform.AuthProvider
	switch cfg.Platform.Mode {
	case "local":
		adapter = platform.NewLocal(cfg.Platform)
	case "rctf2":
		adapter = platform.NewRCTF2(cfg.Platform)
	default:
		log.Error("unsupported PLATFORM_MODE", "mode", cfg.Platform.Mode)
		os.Exit(1)
	}
	pusher, ok := adapter.(platform.ScoreboardPusher)
	if !ok {
		log.Error("platform adapter does not implement ScoreboardPusher")
		os.Exit(1)
	}

	teams, err := adapter.SeedTeams(ctx)
	if err != nil {
		log.Error("seed teams", "err", err)
		os.Exit(1)
	}
	if err := db.SeedTeams(ctx, pool, teams); err != nil {
		log.Error("seed teams into database", "err", err)
		os.Exit(1)
	}

	deps := &core.Deps{
		Config:     cfg,
		DB:         pool,
		Platform:   adapter,
		Scoreboard: pusher,
		Auth:       auth.NewManager(cfg.SessionSecret, cfg.SecureCookies(), 12*time.Hour),
		Logger:     log,
	}

	application, err := app.New(ctx, deps)
	if err != nil {
		log.Error("app", "err", err)
		os.Exit(1)
	}
	defer application.Close()

	srv := &http.Server{
		Addr:              cfg.Platform.ListenAddr,
		Handler:           application.Router(),
		ReadHeaderTimeout: 10 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	errCh := make(chan error, 1)
	go func() {
		log.Info("listening", "addr", cfg.Platform.ListenAddr)
		errCh <- srv.ListenAndServe()
	}()

	select {
	case <-ctx.Done():
	case err := <-errCh:
		if !errors.Is(err, http.ErrServerClosed) {
			log.Error("server", "err", err)
			os.Exit(1)
		}
	}

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		log.Error("shutdown", "err", err)
	}
	log.Info("stopped")
}
