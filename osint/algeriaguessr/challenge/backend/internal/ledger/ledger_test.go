package ledger_test

import (
	"context"
	"io"
	"log/slog"
	"testing"
	"time"

	"algeriaguessr/internal/ledger"
	"algeriaguessr/internal/platform"
	"algeriaguessr/internal/testsupport"

	"github.com/jackc/pgx/v5/pgxpool"
)

func newOutbox(t *testing.T) (*ledger.Outbox, *platform.Local, *pgxpool.Pool) {
	t.Helper()
	pool := testsupport.DB(t)
	local := platform.NewLocal(platform.Config{
		AdminToken: "a", AuthorUploadToken: "b", StageDisplayToken: "c",
	})
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	return ledger.NewOutbox(pool, local, logger), local, pool
}

func TestOutboxRetriesWithBackoffIdempotencyAndAlert(t *testing.T) {
	outbox, local, pool := newOutbox(t)
	ctx := context.Background()
	teamID := "team-01"
	if err := ledger.EnqueuePool(ctx, pool, teamID, 120); err != nil {
		t.Fatal(err)
	}
	var outboxID int64
	if err := pool.QueryRow(ctx, `SELECT id FROM scoreboard_push_outbox WHERE team_id=$1 ORDER BY id DESC LIMIT 1`, teamID).Scan(&outboxID); err != nil {
		t.Fatal(err)
	}

	local.SetFailure(nil)
	if n, err := outbox.RunOnce(ctx); err != nil || n != 0 {
		t.Fatalf("RunOnce with injected failure = %d, %v", n, err)
	}
	var attempts int
	var lastError *string
	var nextRetry time.Time
	if err := pool.QueryRow(ctx, `SELECT attempts, last_error, next_retry_at FROM scoreboard_push_outbox WHERE id=$1`, outboxID).
		Scan(&attempts, &lastError, &nextRetry); err != nil {
		t.Fatal(err)
	}
	if attempts != 1 || lastError == nil {
		t.Fatalf("attempts=%d last_error=%v", attempts, lastError)
	}
	if d := time.Until(nextRetry); d < 500*time.Millisecond || d > 3*time.Second {
		t.Fatalf("first retry delay = %v, want ~1s", d)
	}
	summary, err := outbox.Summary(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if summary.Pending != 1 || summary.AttemptedButPending != 1 || summary.ContinuousFailureAlert {
		t.Fatalf("summary before 2 min: %+v", summary)
	}

	// Backdate the row: continuous failure > 2 min must alert.
	if _, err := pool.Exec(ctx, `UPDATE scoreboard_push_outbox SET created_at = NOW() - INTERVAL '3 minutes' WHERE id=$1`, outboxID); err != nil {
		t.Fatal(err)
	}
	summary, _ = outbox.Summary(ctx)
	if !summary.ContinuousFailureAlert {
		t.Fatalf("continuous failure alert not raised: %+v", summary)
	}

	// Second failure backs off to 2s.
	if _, err := pool.Exec(ctx, `UPDATE scoreboard_push_outbox SET next_retry_at = NOW() - INTERVAL '1 second' WHERE id=$1`, outboxID); err != nil {
		t.Fatal(err)
	}
	if n, _ := outbox.RunOnce(ctx); n != 0 {
		t.Fatalf("second failing run succeeded unexpectedly")
	}
	if err := pool.QueryRow(ctx, `SELECT attempts FROM scoreboard_push_outbox WHERE id=$1`, outboxID).Scan(&attempts); err != nil {
		t.Fatal(err)
	}
	if attempts != 2 {
		t.Fatalf("attempts = %d, want 2", attempts)
	}

	// Clear failure and drain.
	local.ClearFailure()
	if _, err := pool.Exec(ctx, `UPDATE scoreboard_push_outbox SET next_retry_at = NOW() - INTERVAL '1 second' WHERE id=$1`, outboxID); err != nil {
		t.Fatal(err)
	}
	n, err := outbox.RunOnce(ctx)
	if err != nil || n != 1 {
		t.Fatalf("RunOnce after clear = %d, %v", n, err)
	}
	pushes := local.Pushes()
	if len(pushes) != 1 || pushes[0].Points != 120 {
		t.Fatalf("pushes = %+v", pushes)
	}
	if pushes[0].IdempotencyKey != "outbox:"+itoa(outboxID) {
		t.Fatalf("idempotency key = %q", pushes[0].IdempotencyKey)
	}
	var succeeded *time.Time
	if err := pool.QueryRow(ctx, `SELECT succeeded_at FROM scoreboard_push_outbox WHERE id=$1`, outboxID).Scan(&succeeded); err != nil {
		t.Fatal(err)
	}
	if succeeded == nil {
		t.Fatal("row not marked succeeded")
	}
	// Already-succeeded rows are never pushed again.
	if n, _ := outbox.RunOnce(ctx); n != 0 {
		t.Fatal("succeeded row re-pushed")
	}
}

func itoa(v int64) string {
	if v == 0 {
		return "0"
	}
	var digits []byte
	for v > 0 {
		digits = append([]byte{byte('0' + v%10)}, digits...)
		v /= 10
	}
	return string(digits)
}

func TestOutboxResyncAllTeams(t *testing.T) {
	outbox, local, pool := newOutbox(t)
	ctx := context.Background()
	_ = outbox
	if _, err := pool.Exec(ctx, `UPDATE teams SET points = 42 WHERE id = 'team-03'`); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `UPDATE teams SET status = 'DISQUALIFIED' WHERE id = 'team-04'`); err != nil {
		t.Fatal(err)
	}
	board := ledger.New(pool)
	n, err := board.ResyncAll(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if n != 16 {
		t.Fatalf("enqueued = %d, want 16", n)
	}
	var three, four int
	if err := pool.QueryRow(ctx, `SELECT target_points FROM scoreboard_push_outbox WHERE team_id='team-03' ORDER BY id DESC LIMIT 1`).Scan(&three); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `SELECT target_points FROM scoreboard_push_outbox WHERE team_id='team-04' ORDER BY id DESC LIMIT 1`).Scan(&four); err != nil {
		t.Fatal(err)
	}
	if three != 42 || four != 0 {
		t.Fatalf("resync targets = %d/%d, want 42/0", three, four)
	}
	_ = local
}

func TestAdjustClampsAndLedgerIntegrity(t *testing.T) {
	pool := testsupport.DB(t)
	board := ledger.New(pool)
	ctx := context.Background()
	before, after, err := board.Adjust(ctx, "team-01", "set", 900, "admin", "reset high")
	if err != nil {
		t.Fatal(err)
	}
	if before != 0 || after != 500 {
		t.Fatalf("set 900 -> %d -> %d, want 0 -> 500", before, after)
	}
	before, after, err = board.Adjust(ctx, "team-01", "delta", -900, "admin", "reset low")
	if err != nil {
		t.Fatal(err)
	}
	if before != 500 || after != 0 {
		t.Fatalf("delta -900 -> %d -> %d, want 500 -> 0", before, after)
	}
	var bad int
	if err := pool.QueryRow(ctx, `SELECT COUNT(*) FROM points_ledger WHERE delta <> after_pts - before_pts OR after_pts < 0 OR after_pts > 500`).Scan(&bad); err != nil {
		t.Fatal(err)
	}
	if bad != 0 {
		t.Fatalf("%d ledger rows violate delta == after-before", bad)
	}
	var kinds []string
	rows, err := pool.Query(ctx, `SELECT kind FROM points_ledger ORDER BY id`)
	if err != nil {
		t.Fatal(err)
	}
	for rows.Next() {
		var k string
		if err := rows.Scan(&k); err != nil {
			t.Fatal(err)
		}
		kinds = append(kinds, k)
	}
	rows.Close()
	if len(kinds) != 2 || kinds[0] != "admin_reset" || kinds[1] != "admin_adjust" {
		t.Fatalf("ledger kinds = %v", kinds)
	}
	var target int
	if err := pool.QueryRow(ctx, `SELECT target_points FROM scoreboard_push_outbox ORDER BY id DESC LIMIT 1`).Scan(&target); err != nil {
		t.Fatal(err)
	}
	if target != 0 {
		t.Fatalf("last outbox target = %d, want 0", target)
	}
}
