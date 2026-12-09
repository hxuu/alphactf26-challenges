// Package testsupport provides deterministic PostgreSQL and image fixtures for
// the backend integration tests. It refuses to touch any database whose name
// does not end in "_test".
package testsupport

import (
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/jpeg"
	"math/rand"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"algeriaguessr/internal/db"
	"algeriaguessr/internal/media"
	"algeriaguessr/internal/platform"

	"github.com/disintegration/imaging"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

const testLockID int64 = 987654321012

// DefaultTestDSN points at the compose PostgreSQL with a dedicated test db.
func DefaultTestDSN() string {
	if v := os.Getenv("TEST_DATABASE_URL"); v != "" {
		return v
	}
	return "postgres://algeriaguessr:algeriaguessr@localhost:55432/algeriaguessr_test?sslmode=disable"
}

var (
	ensureMu   sync.Mutex
	ensureOnce sync.Map
)

// DB returns a migrated, truncated test pool. The whole test holds a
// PostgreSQL advisory lock so packages running in parallel never trample each
// other's fixtures. If TEST_DATABASE_URL points at a non-test database (the
// Makefile default points at the dev database), the name is rewritten to
// "<name>_test" so the dev database is never touched.
func DB(t *testing.T) *pgxpool.Pool {
	t.Helper()
	dsn := testDSN(t)
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatalf("parse TEST_DATABASE_URL: %v", err)
	}
	if !strings.HasSuffix(cfg.ConnConfig.Database, "_test") {
		t.Fatalf("refusing to run tests against database %q (must end in _test)", cfg.ConnConfig.Database)
	}
	ensureDatabase(t, cfg)
	pool, err := db.Open(context.Background(), dsn, 10)
	if err != nil {
		t.Fatalf("open test database: %v", err)
	}
	if err := db.Migrate(context.Background(), pool); err != nil {
		pool.Close()
		t.Fatalf("migrate test database: %v", err)
	}
	lockConn, err := pool.Acquire(context.Background())
	if err != nil {
		pool.Close()
		t.Fatalf("acquire lock conn: %v", err)
	}
	if _, err := lockConn.Exec(context.Background(), "SELECT pg_advisory_lock($1)", testLockID); err != nil {
		lockConn.Release()
		pool.Close()
		t.Fatalf("advisory lock: %v", err)
	}
	t.Cleanup(func() {
		_, _ = lockConn.Exec(context.Background(), "SELECT pg_advisory_unlock($1)", testLockID)
		lockConn.Release()
		pool.Close()
	})
	Truncate(t, pool)
	SeedTeams(t, pool)
	return pool
}

func testDSN(t *testing.T) string {
	t.Helper()
	raw := DefaultTestDSN()
	u, err := url.Parse(raw)
	if err != nil {
		return raw
	}
	name := strings.TrimPrefix(u.Path, "/")
	if name == "" || strings.HasSuffix(name, "_test") {
		return raw
	}
	u.Path = "/" + name + "_test"
	return u.String()
}

func ensureDatabase(t *testing.T, cfg *pgxpool.Config) {
	t.Helper()
	key := cfg.ConnConfig.Host + ":" + fmt.Sprint(cfg.ConnConfig.Port) + "/" + cfg.ConnConfig.Database
	ensureMu.Lock()
	defer ensureMu.Unlock()
	if _, loaded := ensureOnce.Load(key); loaded {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	adminCfg := cfg.Copy()
	adminCfg.ConnConfig.Database = "postgres"
	admin, err := pgx.ConnectConfig(ctx, adminCfg.ConnConfig)
	if err != nil {
		t.Fatalf("connect postgres database: %v", err)
	}
	defer admin.Close(ctx)
	var exists bool
	if err := admin.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM pg_database WHERE datname = $1)`, cfg.ConnConfig.Database).Scan(&exists); err != nil {
		t.Fatalf("check database: %v", err)
	}
	if !exists {
		if _, err := admin.Exec(ctx, `CREATE DATABASE `+quoteIdent(cfg.ConnConfig.Database)); err != nil {
			// Parallel package test binaries can race the same CREATE DATABASE;
			// duplicate_database means another process won and the DB is ready.
			var pgErr *pgconn.PgError
			if !(errors.As(err, &pgErr) && pgErr.Code == "42P04") {
				t.Fatalf("create test database: %v", err)
			}
		}
	}
	ensureOnce.Store(key, true)
}

func quoteIdent(s string) string {
	return `"` + strings.ReplaceAll(s, `"`, `""`) + `"`
}

// Truncate clears every mutable table and restores default game config.
func Truncate(t *testing.T, pool *pgxpool.Pool) {
	t.Helper()
	ctx := context.Background()
	_, err := pool.Exec(ctx, `TRUNCATE round_submissions, session_rounds, sessions, points_ledger,
		anti_cheat_flags, admin_audit_log, scoreboard_push_outbox, events, images,
		teams, game_config RESTART IDENTITY CASCADE`)
	if err != nil {
		t.Fatalf("truncate: %v", err)
	}
	_, err = pool.Exec(ctx, `INSERT INTO game_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING`)
	if err != nil {
		t.Fatalf("reset game_config: %v", err)
	}
}

// SeedTeams inserts the 16 local teams.
func SeedTeams(t *testing.T, pool *pgxpool.Pool) {
	t.Helper()
	local := platform.NewLocal(platform.Config{
		AdminToken: "test", AuthorUploadToken: "test", StageDisplayToken: "test",
	})
	teams, _ := local.SeedTeams(context.Background())
	if err := db.SeedTeams(context.Background(), pool, teams); err != nil {
		t.Fatalf("seed teams: %v", err)
	}
}

// NewStore returns a media store rooted in a temp dir.
func NewStore(t *testing.T) (*media.Store, *media.Signer) {
	t.Helper()
	store, err := media.NewStore(t.TempDir())
	if err != nil {
		t.Fatalf("store: %v", err)
	}
	signer, err := media.NewSigner("test-signing-secret")
	if err != nil {
		t.Fatalf("signer: %v", err)
	}
	return store, signer
}

// SeedImage inserts a READY image row and writes a served JPEG long enough for
// encryption. It returns the image id and a 1920x1440 served file.
func SeedImage(t *testing.T, pool *pgxpool.Pool, store *media.Store, place string, lat, lng float64, year, wilaya int) string {
	t.Helper()
	img := PatternImage(1920, 1440, place)
	proc, err := media.ProcessImage(EncodeJPEG(t, img, 85))
	if err != nil {
		t.Fatalf("process seed image: %v", err)
	}
	var id string
	err = pool.QueryRow(context.Background(), `
		INSERT INTO images (author, place_name, true_lat, true_lng, true_year, wilaya, region,
			source_type, source_url, evidence_notes, difficulty, rights_confirmed, sha256,
			perceptual_hash, auto_flags, status, raw_path, mime_type, width, height)
		VALUES ('Seed','`+place+`',$1,$2,$3,$4,'north','original_photo','','seed evidence notes for tests','easy',TRUE,
			$5,'dh:0000000000000000;ph:0000000000000000','[]'::jsonb,'READY','',$6,$7,$8)
		RETURNING id::text`,
		lat, lng, year, wilaya, fmt.Sprintf("seed-%s-%d", place, time.Now().UnixNano()),
		"image/jpeg", 1920, 1440).Scan(&id)
	if err != nil {
		t.Fatalf("insert seed image: %v", err)
	}
	servedRel, thumbRel, err := store.SaveProcessed(id, proc.Served, proc.Thumb)
	if err != nil {
		t.Fatalf("save seed image: %v", err)
	}
	if _, err := pool.Exec(context.Background(),
		`UPDATE images SET served_path = $2, thumb_path = $3 WHERE id = $1::uuid`, id, servedRel, thumbRel); err != nil {
		t.Fatalf("update seed paths: %v", err)
	}
	return id
}

// InsertSession creates a DRAFT/LOBBY session with rounds and returns its id.
func InsertSession(t *testing.T, pool *pgxpool.Pool, title, state string, budget int, imageIDs []string, durations []int, multipliers []float64, ks []int) string {
	t.Helper()
	var id string
	if err := pool.QueryRow(context.Background(),
		`INSERT INTO sessions (title, state, ctf_budget) VALUES ($1,$2,$3) RETURNING id::text`,
		title, state, budget).Scan(&id); err != nil {
		t.Fatalf("insert session: %v", err)
	}
	for i, imageID := range imageIDs {
		dur := 90
		if i < len(durations) {
			dur = durations[i]
		}
		mult := 1.0
		if i < len(multipliers) {
			mult = multipliers[i]
		}
		k := 2
		if i < len(ks) {
			k = ks[i]
		}
		if _, err := pool.Exec(context.Background(), `INSERT INTO session_rounds
			(session_id, round_num, image_id, duration_s, multiplier, k_mult)
			VALUES ($1::uuid,$2,$3::uuid,$4,$5,$6)`, id, i+1, imageID, dur, mult, k); err != nil {
			t.Fatalf("insert round: %v", err)
		}
	}
	return id
}

// EncodeJPEG encodes an image at the given quality.
func EncodeJPEG(t *testing.T, img image.Image, quality int) []byte {
	t.Helper()
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, img, &jpeg.Options{Quality: quality}); err != nil {
		t.Fatalf("encode jpeg: %v", err)
	}
	return buf.Bytes()
}

// PatternImage builds a deterministic, photo-like gradient so perceptual
// hashes are stable and distinct between place names.
func PatternImage(w, h int, seed string) image.Image {
	rng := rand.New(rand.NewSource(int64(hashString(seed))))
	base := image.NewRGBA(image.Rect(0, 0, w, h))
	r0 := uint8(40 + rng.Intn(160))
	g0 := uint8(40 + rng.Intn(160))
	b0 := uint8(40 + rng.Intn(160))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			fx := float64(x) / float64(w)
			fy := float64(y) / float64(h)
			base.Set(x, y, color.RGBA{
				R: uint8((float64(r0) + 120*fx) / 2),
				G: uint8((float64(g0) + 90*fy) / 2),
				B: uint8((float64(b0) + 60*(fx+fy)/2) / 2),
				A: 255,
			})
		}
	}
	// Add deterministic structure so dHash/pHash discriminate images.
	for i := 0; i < 24; i++ {
		x := rng.Intn(w - 60)
		y := rng.Intn(h - 60)
		ww := 30 + rng.Intn(120)
		hh := 30 + rng.Intn(120)
		c := color.RGBA{uint8(rng.Intn(255)), uint8(rng.Intn(255)), uint8(rng.Intn(255)), 255}
		for yy := y; yy < y+hh && yy < h; yy++ {
			for xx := x; xx < x+ww && xx < w; xx++ {
				base.Set(xx, yy, c)
			}
		}
	}
	return imaging.Blur(base, 1.2)
}

func hashString(s string) uint32 {
	var h uint32 = 2166136261
	for i := 0; i < len(s); i++ {
		h ^= uint32(s[i])
		h *= 16777619
	}
	return h
}

// EXIFJPEG builds a JPEG with a real APP1/Exif segment containing GPS and
// DateTimeOriginal. It is exported for the local smoke scripts.
func EXIFJPEG(w, h int, lat, lng float64, year int, seed string) ([]byte, error) {
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, PatternImage(w, h, seed), &jpeg.Options{Quality: 85}); err != nil {
		return nil, err
	}
	plain := buf.Bytes()
	exif := buildExif(lat, lng, year)
	seg := make([]byte, 0, len(exif)+10)
	seg = append(seg, 0xFF, 0xE1)
	length := len(exif) + 8
	seg = binary.BigEndian.AppendUint16(seg, uint16(length))
	seg = append(seg, []byte("Exif\x00\x00")...)
	seg = append(seg, exif...)
	out := make([]byte, 0, len(plain)+len(seg))
	out = append(out, plain[:2]...)
	out = append(out, seg...)
	out = append(out, plain[2:]...)
	return out, nil
}

// MakeEXIFJPEG builds a JPEG with a real APP1/Exif segment containing GPS and
// DateTimeOriginal so the parser and soft-flag pipeline are exercised for real.
func MakeEXIFJPEG(t *testing.T, w, h int, lat, lng float64, year int, seed string) []byte {
	t.Helper()
	plain := EncodeJPEG(t, PatternImage(w, h, seed), 85)
	exif := buildExif(lat, lng, year)
	seg := make([]byte, 0, len(exif)+10)
	seg = append(seg, 0xFF, 0xE1)
	length := len(exif) + 8
	seg = binary.BigEndian.AppendUint16(seg, uint16(length))
	seg = append(seg, []byte("Exif\x00\x00")...)
	seg = append(seg, exif...)
	out := make([]byte, 0, len(plain)+len(seg))
	out = append(out, plain[:2]...)
	out = append(out, seg...)
	out = append(out, plain[2:]...)
	return out
}

// buildExif creates a little-endian TIFF with IFD0 -> Exif + GPS IFDs.
func buildExif(lat, lng float64, year int) []byte {
	type entry struct {
		tag   uint16
		typ   uint16
		count uint32
		value uint32
	}
	var b bytes.Buffer
	b.WriteString("II")
	_ = binary.Write(&b, binary.LittleEndian, uint16(42))
	_ = binary.Write(&b, binary.LittleEndian, uint32(8))

	// Layout offsets (header ends at 8):
	// IFD0: 2 + 3*12 + 4 = 42 bytes -> starts 8, next data at 50
	// Exif IFD at 50: 2 + 1*12 + 4 = 18 -> 68
	// GPS IFD at 68: 2 + 4*12 + 4 = 54 -> 122
	// Date string at 122 (20 bytes) -> 142
	// Lat rationals at 142 (24) -> 166
	// Lng rationals at 166 (24) -> 190
	const ifd0Off = 8
	const exifOff = 50
	const gpsOff = 68
	const dateOff = 122
	const latOff = 142
	const lngOff = 166

	writeIFD := func(entries []entry, next uint32) {
		_ = binary.Write(&b, binary.LittleEndian, uint16(len(entries)))
		for _, e := range entries {
			_ = binary.Write(&b, binary.LittleEndian, e.tag)
			_ = binary.Write(&b, binary.LittleEndian, e.typ)
			_ = binary.Write(&b, binary.LittleEndian, e.count)
			_ = binary.Write(&b, binary.LittleEndian, e.value)
		}
		_ = binary.Write(&b, binary.LittleEndian, next)
	}
	_ = ifd0Off
	writeIFD([]entry{
		{0x8769, 4, 1, exifOff},  // ExifIFDPointer
		{0x8825, 4, 1, gpsOff},   // GPSInfoIFDPointer
		{0x0132, 2, 20, dateOff}, // DateTime (backup)
	}, 0)
	if b.Len() != exifOff {
		panic(fmt.Sprintf("exif layout: ifd0 ends at %d, want %d", b.Len(), exifOff))
	}
	writeIFD([]entry{
		{0x9003, 2, 20, dateOff},
	}, 0)
	if b.Len() != gpsOff {
		panic(fmt.Sprintf("exif layout: exif ifd ends at %d, want %d", b.Len(), gpsOff))
	}
	writeIFD([]entry{
		{1, 2, 2, uint32('N')}, // inline ASCII "N\0"
		{2, 5, 3, latOff},
		{3, 2, 2, uint32('E')},
		{4, 5, 3, lngOff},
	}, 0)
	if b.Len() != dateOff {
		panic(fmt.Sprintf("exif layout: gps ifd ends at %d, want %d", b.Len(), dateOff))
	}
	b.WriteString(fmt.Sprintf("%04d:06:15 12:34:56\x00", year))
	for b.Len() < latOff {
		b.WriteByte(0)
	}
	writeRationals := func(v float64) {
		deg := uint32(v)
		rem := (v - float64(deg)) * 60
		min := uint32(rem)
		sec := (rem - float64(min)) * 60
		_ = binary.Write(&b, binary.LittleEndian, deg)
		_ = binary.Write(&b, binary.LittleEndian, uint32(1))
		_ = binary.Write(&b, binary.LittleEndian, min)
		_ = binary.Write(&b, binary.LittleEndian, uint32(1))
		_ = binary.Write(&b, binary.LittleEndian, uint32(sec*10000))
		_ = binary.Write(&b, binary.LittleEndian, uint32(10000))
	}
	writeRationals(abs(lat))
	if b.Len() != lngOff {
		panic(fmt.Sprintf("exif layout: lat ends at %d, want %d", b.Len(), lngOff))
	}
	writeRationals(abs(lng))
	return b.Bytes()
}

func abs(v float64) float64 {
	if v < 0 {
		return -v
	}
	return v
}

// WriteTempFile writes bytes into the store data dir and returns a relative path.
func WriteTempFile(t *testing.T, store *media.Store, rel string, data []byte) string {
	t.Helper()
	abs, err := store.Resolve(rel)
	if err != nil {
		t.Fatalf("resolve: %v", err)
	}
	if err := os.MkdirAll(filepath.Dir(abs), 0o755); err != nil {
		t.Fatalf("mkdir: %v", err)
	}
	if err := os.WriteFile(abs, data, 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}
	return rel
}
