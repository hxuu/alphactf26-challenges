// Package contribute implements the strict Author Portal upload pipeline and
// the shared image-domain queries used by the Admin Verification Workbench.
package contribute

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"math"
	"net/url"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"algeriaguessr/internal/config"
	"algeriaguessr/internal/core"
	"algeriaguessr/internal/media"
	"algeriaguessr/internal/rules"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Flag is one automatic soft-flag badge persisted in images.auto_flags.
type Flag struct {
	Code      string `json:"code"`
	Detail    string `json:"detail"`
	ImageID   string `json:"image_id,omitempty"`
	DistanceM *int   `json:"distance_m,omitempty"`
}

// ValidationError carries structured field errors for HTTP 422.
type ValidationError struct {
	Code    string            `json:"error"`
	Message string            `json:"message"`
	Fields  map[string]string `json:"fields,omitempty"`
}

func (v *ValidationError) Error() string { return v.Message }

func newValidation() *ValidationError {
	return &ValidationError{Code: "validation_failed", Message: "Contribution rejected", Fields: map[string]string{}}
}

func (v *ValidationError) add(field, msg string) { v.Fields[field] = msg }
func (v *ValidationError) empty() bool           { return len(v.Fields) == 0 }

// UploadInput is the fully parsed multipart form plus raw file bytes.
type UploadInput struct {
	Author          string
	TrueLat         float64
	TrueLng         float64
	TrueYear        int
	Wilaya          int
	PlaceName       string
	SourceType      string
	SourceURL       string
	EvidenceNotes   string
	Difficulty      string
	RightsConfirmed bool

	FileName string
	Raw      []byte
}

// UploadResult is the 201 body for a successful contribution.
type UploadResult struct {
	ImageID   string `json:"id"`
	Status    string `json:"status"`
	Author    string `json:"author"`
	Width     int    `json:"width"`
	Height    int    `json:"height"`
	AutoFlags []Flag `json:"auto_flags"`
}

// AuthorRow is the author-safe listing shape (never includes truth).
type AuthorRow struct {
	ID            string    `json:"id"`
	Author        string    `json:"author"`
	PlaceName     string    `json:"place_name"`
	Wilaya        int       `json:"wilaya"`
	Region        string    `json:"region"`
	SourceType    string    `json:"source_type"`
	Difficulty    string    `json:"difficulty"`
	Status        string    `json:"status"`
	AutoFlags     []Flag    `json:"auto_flags"`
	ReviewerNotes string    `json:"reviewer_notes"`
	CreatedAt     time.Time `json:"created_at"`
	Width         int       `json:"width"`
	Height        int       `json:"height"`
}

// Service coordinates validation, persistence and processing.
type Service struct {
	DB     *pgxpool.Pool
	Store  *media.Store
	Logger *slog.Logger
}

func NewService(pool *pgxpool.Pool, store *media.Store, logger *slog.Logger) *Service {
	if logger == nil {
		logger = slog.Default()
	}
	return &Service{DB: pool, Store: store, Logger: logger}
}

// ValidateAndStore runs every hard check, computes soft flags, saves the raw
// file and inserts the PENDING_REVIEW row.
func (s *Service) ValidateAndStore(ctx context.Context, in *UploadInput) (*UploadResult, *ValidationError) {
	if in == nil {
		return nil, &ValidationError{Code: "validation_failed", Message: "Empty contribution"}
	}
	verr := newValidation()

	author := strings.TrimSpace(in.Author)
	if n := utf8.RuneCountInString(author); n < 2 || n > 40 {
		verr.add("author", "must be 2..40 characters after trimming")
	}
	if !finite(in.TrueLat) || in.TrueLat < config.AlgeriaLatMin || in.TrueLat > config.AlgeriaLatMax {
		verr.add("true_lat", "must be a finite latitude within Algeria (18.0..38.5)")
	}
	if !finite(in.TrueLng) || in.TrueLng < config.AlgeriaLngMin || in.TrueLng > config.AlgeriaLngMax {
		verr.add("true_lng", "must be a finite longitude within Algeria (-9.5..12.5)")
	}
	if in.TrueYear < config.YearMin || in.TrueYear > config.YearMax {
		verr.add("true_year", "must be an exact integer year between 1830 and 2026")
	}
	if in.Wilaya < 1 || in.Wilaya > 58 {
		verr.add("wilaya", "must be an integer wilaya code 1..58")
	}
	place := strings.TrimSpace(in.PlaceName)
	if n := utf8.RuneCountInString(place); n < 2 || n > 100 {
		verr.add("place_name", "must be 2..100 characters")
	}
	switch in.SourceType {
	case "original_photo", "family_archive", "internet_hard":
	default:
		verr.add("source_type", "must be original_photo, family_archive or internet_hard")
	}
	srcURL := strings.TrimSpace(in.SourceURL)
	if in.SourceType == "internet_hard" {
		if srcURL == "" {
			verr.add("source_url", "is required for internet_hard")
		} else if !validHTTPURL(srcURL) {
			verr.add("source_url", "must be a valid http(s) URL")
		}
	} else if srcURL != "" && !validHTTPURL(srcURL) {
		verr.add("source_url", "must be a valid http(s) URL when provided")
	}
	notes := strings.TrimSpace(in.EvidenceNotes)
	if utf8.RuneCountInString(notes) < config.EvidenceMinChars {
		verr.add("evidence_notes", fmt.Sprintf("must explain the evidence in at least %d characters", config.EvidenceMinChars))
	}
	switch in.Difficulty {
	case "easy", "medium", "hard":
	default:
		verr.add("difficulty", "must be easy, medium or hard")
	}
	if !in.RightsConfirmed {
		verr.add("rights_confirmed", "must be confirmed true")
	}
	if len(in.Raw) == 0 {
		verr.add("file", "an image file is required")
	} else if int64(len(in.Raw)) > int64(config.ImageMaxUploadMB)<<20 {
		verr.add("file", fmt.Sprintf("must be at most %d MB", config.ImageMaxUploadMB))
	} else if !media.AllowedImageExt(in.FileName) {
		verr.add("file", "must be .jpg, .jpeg, .png or .webp")
	}
	if !verr.empty() {
		return nil, verr
	}

	decoded, err := media.DecodeUpload(in.Raw)
	if err != nil {
		verr.add("file", "is corrupt or an unsupported image format")
		return nil, verr
	}

	sum := sha256.Sum256(in.Raw)
	sha := hex.EncodeToString(sum[:])
	var existingID string
	if err := s.DB.QueryRow(ctx, `SELECT id::text FROM images WHERE sha256 = $1`, sha).Scan(&existingID); err == nil {
		return nil, &ValidationError{
			Code:    "duplicate_image",
			Message: "This exact image has already been contributed",
			Fields:  map[string]string{"file": "exact SHA-256 duplicate of image " + existingID},
		}
	} else if !errors.Is(err, pgx.ErrNoRows) {
		return nil, &ValidationError{Code: "internal", Message: "Could not check duplicate hash"}
	}

	exif := media.ParseExif(in.Raw)
	hashes := media.ComputeHashes(decoded.Image)
	flags, err := s.softFlags(ctx, in, exif, hashes, decoded.LongEdge())
	if err != nil {
		return nil, &ValidationError{Code: "internal", Message: "Could not evaluate upload flags"}
	}

	region, ok := core.RegionForWilaya(in.Wilaya)
	if !ok {
		verr.add("wilaya", "unknown wilaya code")
		return nil, verr
	}
	flagsJSON, _ := json.Marshal(flags)
	// INSERT .. RETURNING generation of the id first, because the raw file name
	// embeds it. Use gen_random_uuid() through the schema default by asking
	// PostgreSQL for the id in the same statement.
	var id string
	var createdAt time.Time
	err = s.DB.QueryRow(ctx, `
		INSERT INTO images (
			author, place_name, true_lat, true_lng, true_year, wilaya, region,
			source_type, source_url, evidence_notes, difficulty, rights_confirmed,
			sha256, perceptual_hash, exif_lat, exif_lng, exif_year, auto_flags,
			status, raw_path, mime_type, width, height
		) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18::jsonb,
			'PENDING_REVIEW','',$19,$20,$21)
		RETURNING id::text, created_at`,
		author, place, in.TrueLat, in.TrueLng, in.TrueYear, in.Wilaya, region,
		in.SourceType, srcURL, notes, in.Difficulty, true,
		sha, hashes.String(), nullableFloat(exif, true), nullableFloat(exif, false), nullableInt(exif),
		string(flagsJSON), decoded.MimeType, decoded.Width, decoded.Height,
	).Scan(&id, &createdAt)
	if err != nil {
		if isUniqueViolation(err) {
			return nil, &ValidationError{Code: "duplicate_image", Message: "This exact image has already been contributed",
				Fields: map[string]string{"file": "exact SHA-256 duplicate"}}
		}
		s.Logger.Error("insert image", "err", err)
		return nil, &ValidationError{Code: "internal", Message: "Could not save contribution"}
	}

	ext := media.ExtForMime(decoded.MimeType)
	rawPath, err := s.Store.SaveRaw(id, ext, in.Raw)
	if err != nil {
		_, _ = s.DB.Exec(ctx, `DELETE FROM images WHERE id = $1::uuid`, id)
		s.Logger.Error("save raw", "err", err, "image", id)
		return nil, &ValidationError{Code: "internal", Message: "Could not store image bytes"}
	}
	if _, err := s.DB.Exec(ctx, `UPDATE images SET raw_path = $1 WHERE id = $2::uuid`, rawPath, id); err != nil {
		_, _ = s.DB.Exec(ctx, `DELETE FROM images WHERE id = $1::uuid`, id)
		s.Logger.Error("update raw path", "err", err, "image", id)
		return nil, &ValidationError{Code: "internal", Message: "Could not finalize contribution"}
	}

	eventPayload, _ := json.Marshal(map[string]any{
		"image_id": id, "author": author, "status": "PENDING_REVIEW",
		"source_type": in.SourceType, "wilaya": in.Wilaya, "flags": len(flags),
	})
	if _, err := s.DB.Exec(ctx, `INSERT INTO events (type, payload) VALUES ('contribute_upload', $1::jsonb)`, string(eventPayload)); err != nil {
		s.Logger.Warn("log contribute upload", "err", err, "image", id)
	}
	return &UploadResult{
		ImageID: id, Status: "PENDING_REVIEW", Author: author,
		Width: decoded.Width, Height: decoded.Height, AutoFlags: flags,
	}, nil
}

func (s *Service) softFlags(ctx context.Context, in *UploadInput, exif media.ExifInfo, hashes media.Hashes, longEdge int) ([]Flag, error) {
	flags := make([]Flag, 0, 5)

	if longEdge > 0 && longEdge < config.ImageWarnRawEdgePx {
		flags = append(flags, Flag{
			Code:   "low_recommended_res",
			Detail: fmt.Sprintf("long edge %d px is below the recommended %d px", longEdge, config.ImageWarnRawEdgePx),
		})
	}

	rows, err := s.DB.Query(ctx, `SELECT id::text, perceptual_hash FROM images`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	existing := make(map[string]media.Hashes, 128)
	for rows.Next() {
		var id, ph string
		if err := rows.Scan(&id, &ph); err != nil {
			return nil, err
		}
		if h, ok := media.ParseHashes(ph); ok {
			existing[id] = h
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if matchID, dist, ok := media.NearDuplicate(hashes, existing, 6); ok {
		flags = append(flags, Flag{
			Code:    "near_duplicate",
			Detail:  fmt.Sprintf("perceptual hash is %d bits from image %s", dist, matchID),
			ImageID: matchID,
		})
	}

	if exif.GPSPresent {
		d := rules.HaversineKm(exif.Lat, exif.Lng, in.TrueLat, in.TrueLng)
		m := int(math.Round(d * 1000))
		if m > config.CameraAccuracyM {
			flags = append(flags, Flag{
				Code:      "exif_gps_mismatch",
				Detail:    fmt.Sprintf("EXIF GPS is %d m from the typed camera position (max %d m)", m, config.CameraAccuracyM),
				DistanceM: &m,
			})
		}
	}
	if exif.Year != 0 && exif.Year != in.TrueYear {
		flags = append(flags, Flag{
			Code:   "exif_year_mismatch",
			Detail: fmt.Sprintf("EXIF DateTimeOriginal year %d differs from true_year %d", exif.Year, in.TrueYear),
		})
	}
	if in.SourceType == "original_photo" && !exif.GPSPresent && exif.Year == 0 {
		flags = append(flags, Flag{
			Code:   "missing_exif_on_original",
			Detail: "original_photo has neither EXIF GPS nor DateTimeOriginal (likely re-compressed by a messenger)",
		})
	}
	return flags, nil
}

func validHTTPURL(raw string) bool {
	u, err := url.Parse(raw)
	if err != nil {
		return false
	}
	if u.Scheme != "http" && u.Scheme != "https" {
		return false
	}
	return u.Host != ""
}

func finite(v float64) bool { return !math.IsNaN(v) && !math.IsInf(v, 0) }

func nullableFloat(exif media.ExifInfo, lat bool) any {
	if !exif.GPSPresent {
		return nil
	}
	if lat {
		return exif.Lat
	}
	return exif.Lng
}

func nullableInt(exif media.ExifInfo) any {
	if exif.Year == 0 {
		return nil
	}
	return exif.Year
}

func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}

// ListByAuthor returns newest-first author-safe rows.
func (s *Service) ListByAuthor(ctx context.Context, author string) ([]AuthorRow, error) {
	q := `SELECT id::text, author, place_name, wilaya, region, source_type, difficulty, status,
	             auto_flags, reviewer_notes, created_at, width, height
	      FROM images`
	args := []any{}
	if strings.TrimSpace(author) != "" {
		q += ` WHERE author = $1`
		args = append(args, strings.TrimSpace(author))
	}
	q += ` ORDER BY created_at DESC, id DESC LIMIT 500`
	rows, err := s.DB.Query(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]AuthorRow, 0)
	for rows.Next() {
		var r AuthorRow
		var flags []byte
		if err := rows.Scan(&r.ID, &r.Author, &r.PlaceName, &r.Wilaya, &r.Region, &r.SourceType,
			&r.Difficulty, &r.Status, &flags, &r.ReviewerNotes, &r.CreatedAt, &r.Width, &r.Height); err != nil {
			return nil, err
		}
		r.AutoFlags = decodeFlags(flags)
		out = append(out, r)
	}
	return out, rows.Err()
}

func decodeFlags(raw []byte) []Flag {
	flags := make([]Flag, 0)
	if len(raw) > 0 {
		_ = json.Unmarshal(raw, &flags)
	}
	return flags
}

// RawPath returns the persisted raw path for one image.
func (s *Service) RawPath(ctx context.Context, id string) (string, string, error) {
	var rawPath, mime string
	err := s.DB.QueryRow(ctx, `SELECT raw_path, mime_type FROM images WHERE id = $1::uuid`, id).Scan(&rawPath, &mime)
	return rawPath, mime, err
}

// ReadRaw loads the original bytes for the author/admin raw endpoint.
func (s *Service) ReadRaw(ctx context.Context, id string) ([]byte, string, error) {
	rawPath, mime, err := s.RawPath(ctx, id)
	if err != nil {
		return nil, "", err
	}
	data, err := s.Store.ReadFile(rawPath)
	return data, mime, err
}

// --- Admin workbench ---

// AdminImage is the full workbench shape (includes truth).
type AdminImage struct {
	ID               string     `json:"id"`
	Author           string     `json:"author"`
	PlaceName        string     `json:"place_name"`
	TrueLat          float64    `json:"true_lat"`
	TrueLng          float64    `json:"true_lng"`
	TrueYear         int        `json:"true_year"`
	Wilaya           int        `json:"wilaya"`
	Region           string     `json:"region"`
	SourceType       string     `json:"source_type"`
	SourceURL        string     `json:"source_url"`
	Evidence         string     `json:"evidence_notes"`
	Difficulty       string     `json:"difficulty"`
	RightsOK         bool       `json:"rights_confirmed"`
	SHA256           string     `json:"sha256"`
	Perceptual       string     `json:"perceptual_hash"`
	Exif             ExifShape  `json:"exif"`
	AutoFlags        []Flag     `json:"auto_flags"`
	Status           string     `json:"status"`
	VerifiedBy       *string    `json:"verified_by,omitempty"`
	VerifiedAt       *time.Time `json:"verified_at,omitempty"`
	ReviewerNote     string     `json:"reviewer_notes"`
	ReviewerIsAuthor bool       `json:"reviewer_is_author"`
	Width            int        `json:"width"`
	Height           int        `json:"height"`
	CreatedAt        time.Time  `json:"created_at"`
	Files            FileURLs   `json:"files"`
}

// ExifShape is the persisted EXIF summary.
type ExifShape struct {
	Present    bool     `json:"present"`
	GPSPresent bool     `json:"gps_present"`
	Lat        *float64 `json:"lat,omitempty"`
	Lng        *float64 `json:"lng,omitempty"`
	Year       *int     `json:"year,omitempty"`
}

// FileURLs are authenticated API paths, never signed media URLs.
type FileURLs struct {
	Raw    string `json:"raw"`
	Thumb  string `json:"thumb,omitempty"`
	Served string `json:"served,omitempty"`
}

// AdminFilter narrows the queue listing.
type AdminFilter struct {
	Status string
	Author string
	Wilaya int
	Region string
	Query  string
}

// ListAdmin returns workbench rows matching the filter.
func (s *Service) ListAdmin(ctx context.Context, f AdminFilter) ([]AdminImage, error) {
	q := `SELECT id::text, author, place_name, true_lat, true_lng, true_year, wilaya, region,
	             source_type, source_url, evidence_notes, difficulty, rights_confirmed,
	             sha256, perceptual_hash, exif_lat, exif_lng, exif_year, auto_flags, status,
	             verified_by, verified_at, reviewer_notes, width, height, created_at,
	             served_path, thumb_path
	      FROM images WHERE 1=1`
	args := []any{}
	n := 0
	add := func(cond string, val any) {
		n++
		q += fmt.Sprintf(" AND "+cond+" = $%d", n)
		args = append(args, val)
	}
	if f.Status != "" {
		add("status", f.Status)
	}
	if f.Author != "" {
		add("author", f.Author)
	}
	if f.Wilaya > 0 {
		add("wilaya", f.Wilaya)
	}
	if f.Region != "" {
		add("region", f.Region)
	}
	if f.Query != "" {
		n++
		q += fmt.Sprintf(" AND (place_name ILIKE '%%'||$%d||'%%' OR author ILIKE '%%'||$%d||'%%')", n, n)
		args = append(args, f.Query)
	}
	q += ` ORDER BY created_at ASC, id ASC LIMIT 500`
	rows, err := s.DB.Query(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]AdminImage, 0)
	for rows.Next() {
		var img AdminImage
		var flags []byte
		var exifLat, exifLng *float64
		var exifYear *int
		var served, thumb *string
		if err := rows.Scan(&img.ID, &img.Author, &img.PlaceName, &img.TrueLat, &img.TrueLng, &img.TrueYear,
			&img.Wilaya, &img.Region, &img.SourceType, &img.SourceURL, &img.Evidence, &img.Difficulty,
			&img.RightsOK, &img.SHA256, &img.Perceptual, &exifLat, &exifLng, &exifYear, &flags,
			&img.Status, &img.VerifiedBy, &img.VerifiedAt, &img.ReviewerNote, &img.Width, &img.Height,
			&img.CreatedAt, &served, &thumb); err != nil {
			return nil, err
		}
		img.AutoFlags = decodeFlags(flags)
		img.Exif = ExifShape{Present: exifLat != nil || exifYear != nil, GPSPresent: exifLat != nil && exifLng != nil, Lat: exifLat, Lng: exifLng, Year: exifYear}
		img.Files = FileURLs{
			Raw:    "/api/admin/images/" + img.ID + "/file?kind=raw",
			Thumb:  s.fileURL(img.ID, "thumb", thumb),
			Served: s.fileURL(img.ID, "served", served),
		}
		img.ReviewerIsAuthor = img.VerifiedBy != nil && *img.VerifiedBy == img.Author
		out = append(out, img)
	}
	return out, rows.Err()
}

// fileURL returns the direct bucket URL when the media store has a public
// base, otherwise the authenticated app endpoint. Raw originals always stay
// behind the app endpoint.
func (s *Service) fileURL(id, kind string, path *string) string {
	if path == nil || *path == "" {
		return ""
	}
	if u := s.Store.PublicURL(*path); u != "" {
		return u
	}
	return "/api/admin/images/" + id + "/file?kind=" + kind
}

// GetAdmin loads one full workbench row.
func (s *Service) GetAdmin(ctx context.Context, id string) (*AdminImage, error) {
	return s.getAdminOne(ctx, id)
}

func (s *Service) getAdminOne(ctx context.Context, id string) (*AdminImage, error) {
	var img AdminImage
	var flags []byte
	var exifLat, exifLng *float64
	var exifYear *int
	var served, thumb *string
	err := s.DB.QueryRow(ctx, `SELECT id::text, author, place_name, true_lat, true_lng, true_year, wilaya, region,
	             source_type, source_url, evidence_notes, difficulty, rights_confirmed,
	             sha256, perceptual_hash, exif_lat, exif_lng, exif_year, auto_flags, status,
	             verified_by, verified_at, reviewer_notes, width, height, created_at,
	             served_path, thumb_path
	      FROM images WHERE id = $1::uuid`, id).Scan(
		&img.ID, &img.Author, &img.PlaceName, &img.TrueLat, &img.TrueLng, &img.TrueYear,
		&img.Wilaya, &img.Region, &img.SourceType, &img.SourceURL, &img.Evidence, &img.Difficulty,
		&img.RightsOK, &img.SHA256, &img.Perceptual, &exifLat, &exifLng, &exifYear, &flags,
		&img.Status, &img.VerifiedBy, &img.VerifiedAt, &img.ReviewerNote, &img.Width, &img.Height,
		&img.CreatedAt, &served, &thumb)
	if err != nil {
		return nil, err
	}
	img.AutoFlags = decodeFlags(flags)
	img.Exif = ExifShape{Present: exifLat != nil || exifYear != nil, GPSPresent: exifLat != nil && exifLng != nil, Lat: exifLat, Lng: exifLng, Year: exifYear}
	img.Files = FileURLs{
		Raw:    "/api/admin/images/" + img.ID + "/file?kind=raw",
		Thumb:  s.fileURL(img.ID, "thumb", thumb),
		Served: s.fileURL(img.ID, "served", served),
	}
	img.ReviewerIsAuthor = img.VerifiedBy != nil && *img.VerifiedBy == img.Author
	return &img, nil
}

// AdminPatch holds the optional corrections accepted by approve.
type AdminPatch struct {
	TrueLat    *float64 `json:"true_lat"`
	TrueLng    *float64 `json:"true_lng"`
	TrueYear   *int     `json:"true_year"`
	Wilaya     *int     `json:"wilaya"`
	PlaceName  *string  `json:"place_name"`
	Difficulty *string  `json:"difficulty"`
}

// Approve re-processes the raw image (stripping all metadata) and transitions
// the row to READY.
func (s *Service) Approve(ctx context.Context, id, adminName, note string, patch AdminPatch) (*AdminImage, error) {
	var status, rawPath, author string
	if err := s.DB.QueryRow(ctx, `SELECT status, raw_path, author FROM images WHERE id = $1::uuid`, id).
		Scan(&status, &rawPath, &author); err != nil {
		return nil, err
	}
	if status != "PENDING_REVIEW" && status != "READY" {
		return nil, fmt.Errorf("only PENDING_REVIEW or READY images can be approved (current: %s)", status)
	}
	raw, err := s.Store.ReadFile(rawPath)
	if err != nil {
		return nil, fmt.Errorf("read raw: %w", err)
	}
	proc, err := media.ProcessImage(raw)
	if err != nil {
		return nil, fmt.Errorf("process image: %w", err)
	}
	servedRel, thumbRel, err := s.Store.SaveProcessed(id, proc.Served, proc.Thumb)
	if err != nil {
		return nil, fmt.Errorf("save processed: %w", err)
	}

	sets := []string{"status = 'READY'", "served_path = $2", "thumb_path = $3", "verified_by = $4", "verified_at = NOW()"}
	args := []any{id, servedRel, thumbRel, adminName}
	next := 5
	addSet := func(expr string, val any) {
		sets = append(sets, fmt.Sprintf("%s = $%d", expr, next))
		args = append(args, val)
		next++
	}
	if patch.TrueLat != nil {
		if !finite(*patch.TrueLat) || *patch.TrueLat < config.AlgeriaLatMin || *patch.TrueLat > config.AlgeriaLatMax {
			return nil, fmt.Errorf("true_lat out of Algeria bounds")
		}
		addSet("true_lat", *patch.TrueLat)
	}
	if patch.TrueLng != nil {
		if !finite(*patch.TrueLng) || *patch.TrueLng < config.AlgeriaLngMin || *patch.TrueLng > config.AlgeriaLngMax {
			return nil, fmt.Errorf("true_lng out of Algeria bounds")
		}
		addSet("true_lng", *patch.TrueLng)
	}
	if patch.TrueYear != nil {
		if *patch.TrueYear < config.YearMin || *patch.TrueYear > config.YearMax {
			return nil, fmt.Errorf("true_year out of range")
		}
		addSet("true_year", *patch.TrueYear)
	}
	if patch.Wilaya != nil {
		region, ok := core.RegionForWilaya(*patch.Wilaya)
		if !ok {
			return nil, fmt.Errorf("wilaya must be 1..58")
		}
		addSet("wilaya", *patch.Wilaya)
		addSet("region", region)
	}
	if patch.PlaceName != nil {
		p := strings.TrimSpace(*patch.PlaceName)
		if n := utf8.RuneCountInString(p); n < 2 || n > 100 {
			return nil, fmt.Errorf("place_name must be 2..100 characters")
		}
		addSet("place_name", p)
	}
	if patch.Difficulty != nil {
		switch *patch.Difficulty {
		case "easy", "medium", "hard":
			addSet("difficulty", *patch.Difficulty)
		default:
			return nil, fmt.Errorf("difficulty must be easy, medium or hard")
		}
	}
	if note != "" {
		addSet("reviewer_notes", note)
	}
	query := `UPDATE images SET ` + strings.Join(sets, ", ") + ` WHERE id = $1::uuid`
	if _, err := s.DB.Exec(ctx, query, args...); err != nil {
		return nil, err
	}
	return s.getAdminOne(ctx, id)
}

// Reject marks a contribution REJECTED with a mandatory author-visible note.
func (s *Service) Reject(ctx context.Context, id, adminName, note string) (*AdminImage, error) {
	note = strings.TrimSpace(note)
	if note == "" {
		return nil, fmt.Errorf("reviewer note is required to reject")
	}
	tag, err := s.DB.Exec(ctx, `UPDATE images
		SET status = 'REJECTED', verified_by = $1, verified_at = NOW(), reviewer_notes = $2
		WHERE id = $3::uuid AND status = 'PENDING_REVIEW'`, adminName, note, id)
	if err != nil {
		return nil, err
	}
	if tag.RowsAffected() == 0 {
		return nil, fmt.Errorf("image not found or no longer pending review (use Retire for READY images)")
	}
	return s.getAdminOne(ctx, id)
}

// Retire removes a READY image from the available pool.
func (s *Service) Retire(ctx context.Context, id, adminName, reason string) (*AdminImage, error) {
	reason = strings.TrimSpace(reason)
	if reason == "" {
		return nil, fmt.Errorf("reason is required to retire")
	}
	tag, err := s.DB.Exec(ctx, `UPDATE images
		SET status = 'RETIRED', verified_by = $1, verified_at = NOW(), reviewer_notes = $2
		WHERE id = $3::uuid AND status IN ('READY','PENDING_REVIEW')`, adminName, reason, id)
	if err != nil {
		return nil, err
	}
	if tag.RowsAffected() == 0 {
		return nil, fmt.Errorf("image not found or not retireable")
	}
	return s.getAdminOne(ctx, id)
}

// AdminFilePath returns the persisted path for kind raw|thumb|served.
func (s *Service) AdminFilePath(ctx context.Context, id, kind string) (string, string, error) {
	var raw, served, thumb *string
	var mime string
	if err := s.DB.QueryRow(ctx, `SELECT raw_path, served_path, thumb_path, mime_type FROM images WHERE id = $1::uuid`, id).
		Scan(&raw, &served, &thumb, &mime); err != nil {
		return "", "", err
	}
	switch kind {
	case "raw":
		if raw == nil {
			return "", "", fmt.Errorf("no raw file")
		}
		return *raw, mime, nil
	case "thumb":
		if thumb == nil {
			return "", "", fmt.Errorf("no thumb file")
		}
		return *thumb, "image/jpeg", nil
	case "served":
		if served == nil {
			return "", "", fmt.Errorf("no served file")
		}
		return *served, "image/jpeg", nil
	default:
		return "", "", fmt.Errorf("kind must be raw, thumb or served")
	}
}

// Pool is the workbench balance summary.
type Pool struct {
	ByStatus map[string]int `json:"by_status"`
	ByWilaya map[string]int `json:"by_wilaya"`
	ByRegion map[string]int `json:"by_region"`
	ByEra    map[string]int `json:"by_era"`
	Total    int            `json:"total"`
}

// PoolStats aggregates the READY pool and the overall status counts.
func (s *Service) PoolStats(ctx context.Context) (*Pool, error) {
	p := &Pool{ByStatus: map[string]int{}, ByWilaya: map[string]int{}, ByRegion: map[string]int{}, ByEra: map[string]int{}}
	rows, err := s.DB.Query(ctx, `SELECT status, COUNT(*) FROM images GROUP BY status`)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var st string
		var n int
		if err := rows.Scan(&st, &n); err != nil {
			rows.Close()
			return nil, err
		}
		p.ByStatus[st] = n
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	rows, err = s.DB.Query(ctx, `SELECT wilaya, region, true_year FROM images WHERE status = 'READY'`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var wilaya, year int
		var region string
		if err := rows.Scan(&wilaya, &region, &year); err != nil {
			return nil, err
		}
		p.Total++
		p.ByWilaya[strconv.Itoa(wilaya)]++
		p.ByRegion[region]++
		p.ByEra[eraFor(year)]++
	}
	return p, rows.Err()
}

func eraFor(year int) string {
	switch {
	case year < 1900:
		return "pre-1900"
	case year < 1950:
		return "1900-1949"
	case year < 1980:
		return "1950-1979"
	case year < 2000:
		return "1980-1999"
	case year < 2020:
		return "2000-2019"
	default:
		return "2020+"
	}
}

// ReadyImages returns the minimal READY image summary used by the session builder.
type ReadyImage struct {
	ID         string    `json:"id"`
	Author     string    `json:"author"`
	PlaceName  string    `json:"place_name"`
	Wilaya     int       `json:"wilaya"`
	Region     string    `json:"region"`
	Difficulty string    `json:"difficulty"`
	TrueYear   int       `json:"true_year"`
	Width      int       `json:"width"`
	Height     int       `json:"height"`
	CreatedAt  time.Time `json:"created_at"`
}

// ListReady lists READY images, newest first.
func (s *Service) ListReady(ctx context.Context) ([]ReadyImage, error) {
	rows, err := s.DB.Query(ctx, `SELECT id::text, author, place_name, wilaya, region, difficulty, true_year, width, height, created_at
		FROM images WHERE status = 'READY' ORDER BY created_at DESC, id DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]ReadyImage, 0)
	for rows.Next() {
		var r ReadyImage
		if err := rows.Scan(&r.ID, &r.Author, &r.PlaceName, &r.Wilaya, &r.Region, &r.Difficulty, &r.TrueYear, &r.Width, &r.Height, &r.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// TruncateForTest is only used by integration tests.
func TruncateForTest(ctx context.Context, pool *pgxpool.Pool) error {
	_, err := pool.Exec(ctx, `TRUNCATE images, sessions, session_rounds, round_submissions, points_ledger, events,
		anti_cheat_flags, admin_audit_log, scoreboard_push_outbox RESTART IDENTITY CASCADE`)
	return err
}
