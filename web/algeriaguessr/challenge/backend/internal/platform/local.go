package platform

import (
	"context"
	"crypto/subtle"
	"errors"
	"fmt"
	"sync"
	"time"
)

// ErrInvalidToken is returned for an unknown or malformed credential.
var ErrInvalidToken = errors.New("invalid token")

// Local is the PLATFORM_MODE=local adapter: sixteen deterministic dev teams,
// fixed role tokens supplied by the environment, and an in-process scoreboard
// sink that can be inspected and made to fail on demand.
type Local struct {
	adminToken  string
	authorToken string
	stageToken  string

	teams       []TeamIdentity
	teamsByTok  map[string]TeamIdentity
	teamByID    map[string]TeamIdentity
	mu          sync.RWMutex
	pushes      []ReceivedPush
	failure     error
	failureFrom time.Time
}

// ReceivedPush is one scoreboard push observed by the mock sink.
type ReceivedPush struct {
	OutboxID       int64     `json:"outbox_id"`
	TeamID         string    `json:"team_id"`
	Points         int       `json:"points"`
	IdempotencyKey string    `json:"idempotency_key"`
	ReceivedAt     time.Time `json:"received_at"`
}

func NewLocal(cfg Config) *Local {
	l := &Local{
		adminToken:  cfg.AdminToken,
		authorToken: cfg.AuthorUploadToken,
		stageToken:  cfg.StageDisplayToken,
		teamsByTok:  make(map[string]TeamIdentity, TeamCount),
		teamByID:    make(map[string]TeamIdentity, TeamCount),
	}
	for i := 1; i <= TeamCount; i++ {
		id := fmt.Sprintf("team-%02d", i)
		name := fmt.Sprintf("Team %02d", i)
		tok := fmt.Sprintf("dev-token-%s", id)
		team := TeamIdentity{TeamID: id, Name: name}
		l.teams = append(l.teams, team)
		l.teamsByTok[tok] = team
		l.teamByID[id] = team
	}
	return l
}

// TeamCount is kept here as a literal to avoid importing the frozen config
// package from the adapter itself; it must stay equal to config.TeamCount.
const TeamCount = 16

func (l *Local) VerifyTeamToken(_ context.Context, token string) (TeamIdentity, error) {
	l.mu.RLock()
	defer l.mu.RUnlock()
	t, ok := l.teamsByTok[token]
	if !ok {
		return TeamIdentity{}, ErrInvalidToken
	}
	return t, nil
}

func (l *Local) VerifyAdminToken(_ context.Context, token string) (AdminIdentity, error) {
	if !constEq(token, l.adminToken) || l.adminToken == "" {
		return AdminIdentity{}, ErrInvalidToken
	}
	return AdminIdentity{AdminID: "admin", Name: "Local Admin"}, nil
}

func (l *Local) VerifyAuthorToken(_ context.Context, token string) bool {
	return l.authorToken != "" && constEq(token, l.authorToken)
}

func (l *Local) VerifyStageToken(_ context.Context, token string) bool {
	return l.stageToken != "" && constEq(token, l.stageToken)
}

func (l *Local) SeedTeams(_ context.Context) ([]TeamIdentity, error) {
	out := make([]TeamIdentity, len(l.teams))
	copy(out, l.teams)
	return out, nil
}

func (l *Local) PushScore(_ context.Context, req ScorePushRequest) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.failure != nil {
		return l.failure
	}
	l.pushes = append(l.pushes, ReceivedPush{
		OutboxID:       req.OutboxID,
		TeamID:         req.TeamID,
		Points:         req.Points,
		IdempotencyKey: req.IdempotencyKey,
		ReceivedAt:     time.Now().UTC(),
	})
	if len(l.pushes) > 4096 {
		l.pushes = l.pushes[len(l.pushes)-4096:]
	}
	return nil
}

// Pushes returns a copy of the sink's observations (newest last).
func (l *Local) Pushes() []ReceivedPush {
	l.mu.RLock()
	defer l.mu.RUnlock()
	out := make([]ReceivedPush, len(l.pushes))
	copy(out, l.pushes)
	return out
}

// SetFailure makes every subsequent push fail until ClearFailure is called.
func (l *Local) SetFailure(err error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if err == nil {
		err = errors.New("scoreboard failure injected")
	}
	l.failure = err
	l.failureFrom = time.Now().UTC()
}

// ClearFailure disables failure injection.
func (l *Local) ClearFailure() {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.failure = nil
	l.failureFrom = time.Time{}
}

// FailureState reports the current injected failure, if any.
func (l *Local) FailureState() (string, time.Time, bool) {
	l.mu.RLock()
	defer l.mu.RUnlock()
	if l.failure == nil {
		return "", time.Time{}, false
	}
	return l.failure.Error(), l.failureFrom, true
}

// ResetPushes clears observations (dev inspection helper).
func (l *Local) ResetPushes() {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.pushes = nil
}

func constEq(a, b string) bool {
	if len(a) != len(b) {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(a), []byte(b)) == 1
}
