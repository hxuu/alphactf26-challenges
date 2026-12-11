package contribute

import (
	"bytes"
	"context"
	"encoding/json"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"algeriaguessr/internal/media"
	"algeriaguessr/internal/testsupport"

	"github.com/jackc/pgx/v5/pgxpool"
)

func baseInput(t *testing.T, raw []byte, name string) *UploadInput {
	t.Helper()
	return &UploadInput{
		Author: "Redha", TrueLat: 36.7538, TrueLng: 3.0588, TrueYear: 1962,
		Wilaya: 250, PlaceName: "Place d'Armes, Oran", SourceType: "original_photo",
		EvidenceNotes: "Street sign matches the 1962 postcard exactly",
		Difficulty:    "medium", RightsConfirmed: true,
		FileName: name, Raw: raw,
	}
}

func newService(t *testing.T) (*Service, *pgxpool.Pool, *media.Store) {
	t.Helper()
	pool := testsupport.DB(t)
	store, _ := testsupport.NewStore(t)
	return NewService(pool, store, nil), pool, store
}

func countImages(t *testing.T, pool *pgxpool.Pool) int {
	t.Helper()
	var n int
	if err := pool.QueryRow(context.Background(), `SELECT COUNT(*) FROM images`).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

func TestUploadHardRejections(t *testing.T) {
	svc, pool, _ := newService(t)
	good := testsupport.EncodeJPEG(t, testsupport.PatternImage(1400, 1200, "hard"), 85)

	cases := []struct {
		name   string
		mutate func(in *UploadInput)
		field  string
	}{
		{"missing author", func(in *UploadInput) { in.Author = " " }, "author"},
		{"out of world lat", func(in *UploadInput) { in.TrueLat = 100 }, "true_lat"},
		{"out of world lng", func(in *UploadInput) { in.TrueLng = 200 }, "true_lng"},
		{"invalid year low", func(in *UploadInput) { in.TrueYear = 1829 }, "true_year"},
		{"invalid year high", func(in *UploadInput) { in.TrueYear = 2027 }, "true_year"},
		{"unknown country", func(in *UploadInput) { in.Wilaya = 999 }, "wilaya"},
		{"short place name", func(in *UploadInput) { in.PlaceName = "x" }, "place_name"},
		{"bad source type", func(in *UploadInput) { in.SourceType = "web" }, "source_type"},
		{"internet hard missing url", func(in *UploadInput) { in.SourceType = "internet_hard" }, "source_url"},
		{"internet hard ftp url", func(in *UploadInput) { in.SourceType = "internet_hard"; in.SourceURL = "ftp://x" }, "source_url"},
		{"short evidence", func(in *UploadInput) { in.EvidenceNotes = "too short" }, "evidence_notes"},
		{"rights false", func(in *UploadInput) { in.RightsConfirmed = false }, "rights_confirmed"},
		{"bad difficulty", func(in *UploadInput) { in.Difficulty = "insane" }, "difficulty"},
		{"corrupt image", func(in *UploadInput) { in.Raw = []byte("not an image") }, "file"},
		{"unsupported extension", func(in *UploadInput) { in.FileName = "photo.gif" }, "file"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			in := baseInput(t, good, "photo.jpg")
			tc.mutate(in)
			_, verr := svc.ValidateAndStore(context.Background(), in)
			if verr == nil {
				t.Fatalf("expected validation error for %s", tc.name)
			}
			if verr.Code != "validation_failed" {
				t.Fatalf("code = %q", verr.Code)
			}
			if _, ok := verr.Fields[tc.field]; !ok {
				t.Fatalf("expected field error %q, got %+v", tc.field, verr.Fields)
			}
		})
	}
	if n := countImages(t, pool); n != 0 {
		t.Fatalf("hard rejects must save nothing, found %d rows", n)
	}
}

func TestUploadAcceptsSmallResolution(t *testing.T) {
	svc, pool, _ := newService(t)
	raw := testsupport.EncodeJPEG(t, testsupport.PatternImage(640, 480, "small-archive"), 85)
	got, verr := svc.ValidateAndStore(context.Background(), baseInput(t, raw, "small.jpg"))
	if verr != nil {
		t.Fatalf("small upload rejected: %+v", verr)
	}
	if got.Width != 640 || got.Height != 480 {
		t.Fatalf("dimensions = %dx%d, want 640x480", got.Width, got.Height)
	}
	if n := countImages(t, pool); n != 1 {
		t.Fatalf("small upload saved %d rows, want 1", n)
	}
}

func TestUploadRejectsExactDuplicate(t *testing.T) {
	svc, pool, _ := newService(t)
	raw := testsupport.EncodeJPEG(t, testsupport.PatternImage(1400, 1200, "dup"), 85)
	first, verr := svc.ValidateAndStore(context.Background(), baseInput(t, raw, "a.jpg"))
	if verr != nil {
		t.Fatalf("first upload: %+v", verr)
	}
	second := baseInput(t, raw, "b.jpg")
	_, verr = svc.ValidateAndStore(context.Background(), second)
	if verr == nil || verr.Code != "duplicate_image" {
		t.Fatalf("expected duplicate_image, got %+v", verr)
	}
	if n := countImages(t, pool); n != 1 {
		t.Fatalf("duplicate must not be saved, rows=%d", n)
	}
	var status string
	if err := pool.QueryRow(context.Background(), `SELECT status FROM images WHERE id = $1::uuid`, first.ImageID).Scan(&status); err != nil {
		t.Fatal(err)
	}
	if status != "PENDING_REVIEW" {
		t.Fatalf("status = %s, want PENDING_REVIEW", status)
	}
}

func flagSet(flags []Flag) map[string]Flag {
	out := map[string]Flag{}
	for _, f := range flags {
		out[f.Code] = f
	}
	return out
}

func TestSoftFlagsAndApproveStripsMetadata(t *testing.T) {
	svc, pool, store := newService(t)

	// EXIF GPS 1.2 km from the typed pin and a mismatched year.
	raw := testsupport.MakeEXIFJPEG(t, 2400, 1600, 36.7410, 3.0500, 1958, "s22")
	in := baseInput(t, raw, "exif.jpg")
	in.TrueYear = 1962
	res, verr := svc.ValidateAndStore(context.Background(), in)
	if verr != nil {
		t.Fatalf("upload: %+v", verr)
	}
	flags := flagSet(res.AutoFlags)
	if _, ok := flags["exif_gps_mismatch"]; !ok {
		t.Fatalf("missing exif_gps_mismatch: %+v", res.AutoFlags)
	}
	if flags["exif_gps_mismatch"].DistanceM == nil || *flags["exif_gps_mismatch"].DistanceM < 250 {
		t.Fatalf("gps mismatch distance not recorded: %+v", flags["exif_gps_mismatch"])
	}
	if _, ok := flags["exif_year_mismatch"]; !ok {
		t.Fatalf("missing exif_year_mismatch: %+v", res.AutoFlags)
	}

	var exifLat, exifLng *float64
	var exifYear *int
	if err := pool.QueryRow(context.Background(), `SELECT exif_lat, exif_lng, exif_year FROM images WHERE id = $1::uuid`, res.ImageID).
		Scan(&exifLat, &exifLng, &exifYear); err != nil {
		t.Fatal(err)
	}
	if exifLat == nil || exifYear == nil || *exifYear != 1958 {
		t.Fatalf("persisted exif wrong: lat=%v year=%v", exifLat, exifYear)
	}

	// Approve -> READY, clean served JPEG.
	img, err := svc.Approve(context.Background(), res.ImageID, "Reviewer", "Checked", AdminPatch{})
	if err != nil {
		t.Fatalf("approve: %v", err)
	}
	if img.Status != "READY" || img.Files.Served == "" || img.Files.Thumb == "" {
		t.Fatalf("approved image shape: %+v", img)
	}
	if img.ReviewerIsAuthor {
		t.Fatal("reviewer is author warning should be false")
	}
	var servedPath, thumbPath string
	if err := pool.QueryRow(context.Background(), `SELECT served_path, thumb_path FROM images WHERE id = $1::uuid`, res.ImageID).
		Scan(&servedPath, &thumbPath); err != nil {
		t.Fatal(err)
	}
	served, err := store.ReadFile(servedPath)
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(served, []byte("Exif")) {
		t.Fatal("served image still contains an Exif marker")
	}
	if bytes.Contains(served, []byte("1958:06:15")) {
		t.Fatal("served image still contains the original date")
	}
	if info := media.ParseExif(served); info.Present || info.GPSPresent {
		t.Fatalf("served image parses EXIF: %+v", info)
	}
	rw := testsupport.PatternImage(1920, 1440, "x")
	_ = rw

	// A plain original_photo must be flagged as missing EXIF.
	plain := testsupport.EncodeJPEG(t, testsupport.PatternImage(1400, 1200, "noexif"), 85)
	plainRes, verr := svc.ValidateAndStore(context.Background(), baseInput(t, plain, "plain.jpg"))
	if verr != nil {
		t.Fatalf("plain upload: %+v", verr)
	}
	if _, ok := flagSet(plainRes.AutoFlags)["missing_exif_on_original"]; !ok {
		t.Fatalf("missing_exif_on_original not flagged: %+v", plainRes.AutoFlags)
	}

	// Near duplicate: same pixels re-encoded at a different quality.
	near := testsupport.EncodeJPEG(t, testsupport.PatternImage(1400, 1200, "noexif"), 75)
	nearRes, verr := svc.ValidateAndStore(context.Background(), baseInput(t, near, "near.jpg"))
	if verr != nil {
		t.Fatalf("near upload: %+v", verr)
	}
	nf, ok := flagSet(nearRes.AutoFlags)["near_duplicate"]
	if !ok {
		t.Fatalf("near_duplicate not flagged: %+v", nearRes.AutoFlags)
	}
	if nf.ImageID == "" {
		t.Fatal("near duplicate must record the matching image_id")
	}
}

func TestLowRecommendedResFlag(t *testing.T) {
	svc, _, _ := newService(t)
	raw := testsupport.EncodeJPEG(t, testsupport.PatternImage(1500, 1300, "lowres"), 85)
	res, verr := svc.ValidateAndStore(context.Background(), baseInput(t, raw, "low.jpg"))
	if verr != nil {
		t.Fatalf("upload: %+v", verr)
	}
	if _, ok := flagSet(res.AutoFlags)["low_recommended_res"]; !ok {
		t.Fatalf("low_recommended_res not flagged: %+v", res.AutoFlags)
	}
}

func TestMultipartHTTPValidationAndSuccess(t *testing.T) {
	svc, pool, _ := newService(t)
	handler := NewHandler(svc)
	raw := testsupport.EncodeJPEG(t, testsupport.PatternImage(1400, 1200, "http"), 85)

	makeReq := func(fields map[string]string, file []byte, name string) *http.Request {
		var buf bytes.Buffer
		mw := multipart.NewWriter(&buf)
		_ = mw.WriteField("author", fields["author"])
		_ = mw.WriteField("true_lat", fields["true_lat"])
		_ = mw.WriteField("true_lng", fields["true_lng"])
		_ = mw.WriteField("true_year", fields["true_year"])
		_ = mw.WriteField("wilaya", fields["wilaya"])
		_ = mw.WriteField("place_name", fields["place_name"])
		_ = mw.WriteField("source_type", fields["source_type"])
		_ = mw.WriteField("source_url", fields["source_url"])
		_ = mw.WriteField("evidence_notes", fields["evidence_notes"])
		_ = mw.WriteField("difficulty", fields["difficulty"])
		_ = mw.WriteField("rights_confirmed", fields["rights_confirmed"])
		fw, _ := mw.CreateFormFile("file", name)
		_, _ = fw.Write(file)
		_ = mw.Close()
		req := httptest.NewRequest(http.MethodPost, "/api/contribute/images", &buf)
		req.Header.Set("Content-Type", mw.FormDataContentType())
		return req
	}
	goodFields := map[string]string{
		"author": "Redha", "true_lat": "36.7538", "true_lng": "3.0588", "true_year": "1962",
		"wilaya": "250", "place_name": "Place d'Armes", "source_type": "original_photo",
		"source_url": "", "evidence_notes": "The facade matches the archive postcard",
		"difficulty": "medium", "rights_confirmed": "true",
	}

	rec := httptest.NewRecorder()
	handler.ServeUpload(rec, makeReq(goodFields, raw, "photo.jpg"))
	if rec.Code != http.StatusCreated {
		t.Fatalf("success status = %d body=%s", rec.Code, rec.Body.String())
	}
	var body struct {
		Image UploadResult `json:"image"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body.Image.Status != "PENDING_REVIEW" || body.Image.ImageID == "" {
		t.Fatalf("unexpected body: %s", rec.Body.String())
	}

	bad := map[string]string{}
	for k, v := range goodFields {
		bad[k] = v
	}
	bad["true_lat"] = "100"
	bad["evidence_notes"] = "short"
	rec = httptest.NewRecorder()
	handler.ServeUpload(rec, makeReq(bad, raw, "photo2.jpg"))
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("validation status = %d body=%s", rec.Code, rec.Body.String())
	}
	var errBody struct {
		Error  string            `json:"error"`
		Fields map[string]string `json:"fields"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &errBody); err != nil {
		t.Fatal(err)
	}
	if errBody.Error != "validation_failed" || errBody.Fields["true_lat"] == "" || errBody.Fields["evidence_notes"] == "" {
		t.Fatalf("structured errors missing: %s", rec.Body.String())
	}

	// Exact duplicate through HTTP: 422 duplicate_image.
	rec = httptest.NewRecorder()
	handler.ServeUpload(rec, makeReq(goodFields, raw, "photo3.jpg"))
	if rec.Code != http.StatusUnprocessableEntity || !strings.Contains(rec.Body.String(), "duplicate_image") {
		t.Fatalf("duplicate status = %d body=%s", rec.Code, rec.Body.String())
	}
	if n := countImages(t, pool); n != 1 {
		t.Fatalf("expected exactly one image, got %d", n)
	}
}

func TestRejectRequiresNoteAndAuthorListingHasNoTruth(t *testing.T) {
	svc, pool, _ := newService(t)
	raw := testsupport.EncodeJPEG(t, testsupport.PatternImage(1400, 1200, "reject"), 85)
	res, verr := svc.ValidateAndStore(context.Background(), baseInput(t, raw, "r.jpg"))
	if verr != nil {
		t.Fatalf("upload: %+v", verr)
	}
	if _, err := svc.Reject(context.Background(), res.ImageID, "Reviewer", "  "); err == nil {
		t.Fatal("reject without note must fail")
	}
	if _, err := svc.Reject(context.Background(), res.ImageID, "Reviewer", "Wrong region entirely"); err != nil {
		t.Fatalf("reject: %v", err)
	}
	rows, err := svc.ListByAuthor(context.Background(), "Redha")
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != 1 || rows[0].Status != "REJECTED" || rows[0].ReviewerNotes == "" {
		t.Fatalf("listing: %+v", rows)
	}
	encoded, _ := json.Marshal(rows)
	if strings.Contains(string(encoded), "true_lat") || strings.Contains(string(encoded), "36.7538") {
		t.Fatalf("author listing leaked truth: %s", encoded)
	}
	_ = pool
}
