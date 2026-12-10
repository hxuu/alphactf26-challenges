package api

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"log"
	"net/http"
	"strings"
	"time"

	"echofeed/internal/config"
	"echofeed/internal/db"
	"echofeed/internal/team"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/golang-jwt/jwt/v5"
)

const accessTokenTTL = 30 * time.Minute
const refreshTokenTTL = 30 * 24 * time.Hour

type Server struct {
	cfg      config.Config
	resolver team.Resolver
	db       *db.Manager
	jwtKey   []byte
	mailer   Mailer
}

type Mailer interface {
	SendRecovery(ctx context.Context, email, requestID, proof string) error
}

type logMailer struct{}

func (logMailer) SendRecovery(_ context.Context, email, requestID, _ string) error {
	log.Printf("recovery mail queued email=%s request=%s", email, requestID)
	return nil
}

type accessClaims struct {
	TeamID string `json:"team"`
	jwt.RegisteredClaims
}

func NewServer(cfg config.Config, resolver team.Resolver, manager *db.Manager) http.Handler {
	s := &Server{
		cfg:      cfg,
		resolver: resolver,
		db:       manager,
		jwtKey:   []byte(cfg.JWTSecret),
		mailer:   logMailer{},
	}

	router := chi.NewRouter()
	router.Use(middleware.RequestID)
	router.Use(middleware.RealIP)
	router.Use(middleware.Recoverer)
	router.Use(middleware.Timeout(60 * time.Second))

	router.Get("/healthz", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})

	router.Route("/api", func(router chi.Router) {
		router.Use(s.teamMiddleware)

		router.Get("/legacy/v1/migration/directory", s.handleLegacyDirectory)

		router.Route("/v1", func(router chi.Router) {
			router.Post("/auth/register", s.handleRegister)
			router.Post("/auth/login", s.handleLogin)
			router.Post("/auth/refresh", s.handleRefresh)
			router.Post("/auth/logout", s.handleLogout)
			router.Post("/auth/recovery/start", s.handleRecoveryStart)
			router.Post("/auth/recovery/complete", s.handleRecoveryComplete)

			router.Group(func(router chi.Router) {
				router.Use(s.authMiddleware)
				router.Get("/me", s.handleMe)
				router.Post("/auth/change-password", s.handleChangePassword)
				router.Get("/feed", s.handleFeed)
				router.Post("/posts", s.handleCreatePost)
				router.Get("/users/{handle}", s.handleUserProfile)
				router.Post("/users/{id}/follow", s.handleFollow)
				router.Delete("/users/{id}/follow", s.handleUnfollow)
				router.Get("/search", s.handleSearch)
				router.Get("/messages/conversations", s.handleConversations)
				router.Get("/messages/conversations/{id}", s.handleConversationMessages)
				router.Post("/messages/conversations/{id}/messages", s.handleSendMessage)
			})
		})
	})

	return router
}

func (s *Server) teamMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		token := strings.TrimSpace(r.Header.Get("X-RCTF-Token"))
		if token == "" {
			token = strings.TrimSpace(r.Header.Get("X-Team-Token"))
		}
		identity, err := s.resolver.Resolve(r.Context(), token)
		if err != nil {
			writeError(w, http.StatusUnauthorized, "unauthorized", "Invalid team context")
			return
		}
		ctx := context.WithValue(r.Context(), teamContextKey, identity)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

func (s *Server) authMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		header := r.Header.Get("Authorization")
		if !strings.HasPrefix(header, "Bearer ") {
			writeError(w, http.StatusUnauthorized, "unauthorized", "Authentication required")
			return
		}
		claims, err := s.parseAccess(strings.TrimSpace(strings.TrimPrefix(header, "Bearer ")))
		if err != nil {
			writeError(w, http.StatusUnauthorized, "unauthorized", "Authentication required")
			return
		}
		identity, ok := teamFrom(r.Context())
		if !ok || claims.TeamID != identity.TeamID {
			writeError(w, http.StatusUnauthorized, "unauthorized", "Authentication required")
			return
		}
		ctx := context.WithValue(r.Context(), userContextKey, claims.Subject)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

func (s *Server) teamDB(ctx context.Context) (*db.Team, error) {
	identity, ok := teamFrom(ctx)
	if !ok {
		return nil, fmt.Errorf("missing team context")
	}
	return s.db.Team(ctx, identity.TeamID, identity.Name)
}

func (s *Server) signAccess(userID, teamID string) (string, int, error) {
	now := time.Now()
	claims := accessClaims{
		TeamID: teamID,
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   userID,
			Issuer:    "echofeed",
			IssuedAt:  jwt.NewNumericDate(now),
			ExpiresAt: jwt.NewNumericDate(now.Add(accessTokenTTL)),
		},
	}
	token := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	signed, err := token.SignedString(s.jwtKey)
	if err != nil {
		return "", 0, err
	}
	return signed, int(accessTokenTTL.Seconds()), nil
}

func (s *Server) parseAccess(raw string) (*accessClaims, error) {
	token, err := jwt.ParseWithClaims(raw, &accessClaims{}, func(token *jwt.Token) (any, error) {
		if token.Method != jwt.SigningMethodHS256 {
			return nil, fmt.Errorf("unexpected signing method")
		}
		return s.jwtKey, nil
	})
	if err != nil {
		return nil, err
	}
	claims, ok := token.Claims.(*accessClaims)
	if !ok || !token.Valid || claims.Subject == "" || claims.TeamID == "" {
		return nil, fmt.Errorf("invalid token")
	}
	return claims, nil
}

func randomToken() string {
	buffer := make([]byte, 32)
	if _, err := rand.Read(buffer); err != nil {
		panic(err)
	}
	return base64.RawURLEncoding.EncodeToString(buffer)
}

func tokenHash(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}
