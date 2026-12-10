package main

import (
	"context"
	"encoding/hex"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"echofeed/internal/api"
	"echofeed/internal/config"
	"echofeed/internal/db"
	"echofeed/internal/team"
)

func main() {
	cfg, err := config.Load()
	if err != nil {
		log.Fatalf("config: %v", err)
	}
	roleSecret, err := hex.DecodeString(cfg.RoleSecret)
	if err != nil || len(roleSecret) == 0 {
		roleSecret = []byte(cfg.RoleSecret)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	manager, err := db.New(ctx, cfg.AdminDatabaseURL, roleSecret, cfg.RootSecret, cfg.Flag)
	if err != nil {
		log.Fatalf("database: %v", err)
	}
	defer manager.Close()

	var resolver team.Resolver
	if cfg.Mode == "rctf2" {
		resolver = team.NewRCTF2(cfg.RCTFBaseURL, cfg.RCTFVerifyPath, cfg.RCTFProfilePath)
	} else {
		resolver = team.NewLocal()
	}

	server := &http.Server{
		Addr:              cfg.Addr,
		Handler:           api.NewServer(cfg, resolver, manager),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      60 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	go func() {
		log.Printf("echofeed listening on %s mode=%s", cfg.Addr, cfg.Mode)
		if err := server.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("listen: %v", err)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop
	shutdownCtx, shutdownCancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer shutdownCancel()
	_ = server.Shutdown(shutdownCtx)
}
