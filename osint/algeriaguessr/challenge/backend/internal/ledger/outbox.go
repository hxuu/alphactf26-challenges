package ledger

import (
	"context"
	"fmt"
	"log/slog"
	"sync"
	"time"

	"algeriaguessr/internal/config"
	"algeriaguessr/internal/platform"

	"github.com/jackc/pgx/v5/pgxpool"
)

// Outbox drains scoreboard_push_outbox into the platform pusher with
// exponential backoff 1s, 2s, 4s ... capped at 60s.
type Outbox struct {
	pool   *pgxpool.Pool
	pusher platform.ScoreboardPusher
	logger *slog.Logger
	now    func() time.Time

	mu          sync.Mutex
	lastAlertAt time.Time
}

func NewOutbox(pool *pgxpool.Pool, pusher platform.ScoreboardPusher, logger *slog.Logger) *Outbox {
	if logger == nil {
		logger = slog.Default()
	}
	return &Outbox{pool: pool, pusher: pusher, logger: logger, now: time.Now}
}

// Run polls until ctx is cancelled.
func (o *Outbox) Run(ctx context.Context) {
	ticker := time.NewTicker(500 * time.Millisecond)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			if _, err := o.RunOnce(ctx); err != nil && ctx.Err() == nil {
				o.logger.Warn("outbox drain", "err", err)
			}
		}
	}
}

// RunOnce drains one batch of due rows. It returns how many rows succeeded.
func (o *Outbox) RunOnce(ctx context.Context) (int, error) {
	rows, err := o.pool.Query(ctx, `
		SELECT id, team_id, target_points, attempts
		FROM scoreboard_push_outbox
		WHERE succeeded_at IS NULL AND next_retry_at <= NOW()
		ORDER BY id ASC
		LIMIT 50`)
	if err != nil {
		return 0, err
	}
	type job struct {
		id       int64
		teamID   string
		points   int
		attempts int
	}
	var jobs []job
	for rows.Next() {
		var j job
		if err := rows.Scan(&j.id, &j.teamID, &j.points, &j.attempts); err != nil {
			rows.Close()
			return 0, err
		}
		jobs = append(jobs, j)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return 0, err
	}
	rows.Close()

	succeeded := 0
	for _, j := range jobs {
		pushCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
		err := o.pusher.PushScore(pushCtx, platform.ScorePushRequest{
			OutboxID:       j.id,
			TeamID:         j.teamID,
			Points:         j.points,
			IdempotencyKey: fmt.Sprintf("outbox:%d", j.id),
		})
		cancel()
		if err != nil {
			delay := backoffSeconds(j.attempts)
			_, uerr := o.pool.Exec(ctx, `
				UPDATE scoreboard_push_outbox
				SET attempts = attempts + 1, last_error = $2,
				    next_retry_at = NOW() + ($3::int * INTERVAL '1 second')
				WHERE id = $1`, j.id, err.Error(), delay)
			if uerr != nil {
				o.logger.Warn("outbox failure update", "err", uerr, "id", j.id)
			}
			o.logger.Warn("scoreboard push failed", "id", j.id, "team", j.teamID, "attempts", j.attempts+1, "retry_s", delay, "err", err)
			continue
		}
		if _, err := o.pool.Exec(ctx, `UPDATE scoreboard_push_outbox SET succeeded_at = NOW(), last_error = NULL WHERE id = $1`, j.id); err != nil {
			o.logger.Warn("outbox success update", "err", err, "id", j.id)
			continue
		}
		succeeded++
	}
	o.checkAlert(ctx)
	return succeeded, nil
}

func backoffSeconds(attempts int) int {
	if attempts < 0 {
		attempts = 0
	}
	if attempts > 6 {
		attempts = 6
	}
	d := 1 << attempts
	if d > 60 {
		d = 60
	}
	return d
}

func (o *Outbox) checkAlert(ctx context.Context) {
	var oldest *time.Time
	err := o.pool.QueryRow(ctx, `
		SELECT MIN(created_at) FROM scoreboard_push_outbox
		WHERE succeeded_at IS NULL AND attempts > 0`).Scan(&oldest)
	if err != nil || oldest == nil {
		return
	}
	threshold := time.Duration(config.ScoreboardFailAlertMin) * time.Minute
	if o.now().Sub(*oldest) < threshold {
		return
	}
	o.mu.Lock()
	defer o.mu.Unlock()
	if o.now().Sub(o.lastAlertAt) < time.Minute {
		return
	}
	o.lastAlertAt = o.now()
	o.logger.Error("ALERT: scoreboard pushes failing continuously",
		"since", oldest.UTC().Format(time.RFC3339), "threshold_min", config.ScoreboardFailAlertMin)
}

// Summary is the admin scoreboard view.
type Summary struct {
	Pending                int        `json:"pending"`
	Succeeded              int        `json:"succeeded"`
	AttemptedButPending    int        `json:"failing"`
	OldestPendingAt        *time.Time `json:"oldest_pending_at,omitempty"`
	ContinuousFailureAlert bool       `json:"continuous_failure_alert"`
	LastError              string     `json:"last_error,omitempty"`
}

// Summary computes the outbox state for /api/admin/scoreboard.
func (o *Outbox) Summary(ctx context.Context) (*Summary, error) {
	s := &Summary{}
	err := o.pool.QueryRow(ctx, `
		SELECT
			COUNT(*) FILTER (WHERE succeeded_at IS NULL),
			COUNT(*) FILTER (WHERE succeeded_at IS NOT NULL),
			COUNT(*) FILTER (WHERE succeeded_at IS NULL AND attempts > 0),
			MIN(created_at) FILTER (WHERE succeeded_at IS NULL)
		FROM scoreboard_push_outbox`).Scan(&s.Pending, &s.Succeeded, &s.AttemptedButPending, &s.OldestPendingAt)
	if err != nil {
		return nil, err
	}
	if s.AttemptedButPending > 0 {
		_ = o.pool.QueryRow(ctx, `SELECT last_error FROM scoreboard_push_outbox
			WHERE succeeded_at IS NULL AND attempts > 0 ORDER BY id DESC LIMIT 1`).Scan(&s.LastError)
	}
	if s.OldestPendingAt != nil {
		var oldestFailing *time.Time
		_ = o.pool.QueryRow(ctx, `SELECT MIN(created_at) FROM scoreboard_push_outbox
			WHERE succeeded_at IS NULL AND attempts > 0`).Scan(&oldestFailing)
		if oldestFailing != nil && o.now().Sub(*oldestFailing) >= time.Duration(config.ScoreboardFailAlertMin)*time.Minute {
			s.ContinuousFailureAlert = true
		}
	}
	return s, nil
}

// OutboxRow is one recent outbox entry for the admin view.
type OutboxRow struct {
	ID          int64      `json:"id"`
	TeamID      string     `json:"team_id"`
	Target      int        `json:"target_points"`
	Attempts    int        `json:"attempts"`
	LastError   *string    `json:"last_error,omitempty"`
	NextRetryAt time.Time  `json:"next_retry_at"`
	SucceededAt *time.Time `json:"succeeded_at,omitempty"`
	CreatedAt   time.Time  `json:"created_at"`
}

// Recent lists the newest outbox rows.
func (o *Outbox) Recent(ctx context.Context, limit int) ([]OutboxRow, error) {
	if limit <= 0 || limit > 500 {
		limit = 50
	}
	rows, err := o.pool.Query(ctx, `SELECT id, team_id, target_points, attempts, last_error, next_retry_at, succeeded_at, created_at
		FROM scoreboard_push_outbox ORDER BY id DESC LIMIT $1`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]OutboxRow, 0)
	for rows.Next() {
		var r OutboxRow
		if err := rows.Scan(&r.ID, &r.TeamID, &r.Target, &r.Attempts, &r.LastError, &r.NextRetryAt, &r.SucceededAt, &r.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}
