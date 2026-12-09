package contribute

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"algeriaguessr/internal/config"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

// Handler exposes the Author Portal REST surface.
type Handler struct {
	Service *Service
	// MaxUploadBytes caps the multipart request body.
	MaxUploadBytes int64

	mu   sync.Mutex
	hits map[string][]time.Time
	now  func() time.Time
}

func NewHandler(svc *Service) *Handler {
	return &Handler{
		Service:        svc,
		MaxUploadBytes: int64(config.ImageMaxUploadMB)<<20 + (2 << 20),
		hits:           make(map[string][]time.Time),
		now:            time.Now,
	}
}

// ServeUpload handles POST /api/contribute/images.
func (h *Handler) ServeUpload(w http.ResponseWriter, r *http.Request) {
	if !h.allowUpload(clientIP(r)) {
		writeJSON(w, http.StatusTooManyRequests, map[string]any{
			"error":   "rate_limited",
			"message": "Too many uploads from this address (max 20 per minute)",
		})
		return
	}
	in, verr := parseUpload(w, r, h.MaxUploadBytes)
	if verr != nil {
		writeValidation(w, verr)
		return
	}
	res, verr := h.Service.ValidateAndStore(r.Context(), in)
	if verr != nil {
		writeValidation(w, verr)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"image": res})
}

// ServeList handles GET /api/contribute/images?author=<handle>.
func (h *Handler) ServeList(w http.ResponseWriter, r *http.Request) {
	author := strings.TrimSpace(r.URL.Query().Get("author"))
	if author == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{
			"error":   "author_required",
			"message": "Add the contributor name to list submissions",
		})
		return
	}
	rows, err := h.Service.ListByAuthor(r.Context(), author)
	if err != nil {
		h.Service.Logger.Error("list contributions", "err", err)
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "internal", "message": "Could not list contributions"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"images": rows})
}

// ServeRaw handles GET /api/contribute/images/{id}/raw (author/admin only).
func (h *Handler) ServeRaw(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	data, mime, err := h.Service.ReadRaw(r.Context(), id)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			writeJSON(w, http.StatusNotFound, map[string]any{"error": "not_found", "message": "Image not found"})
			return
		}
		h.Service.Logger.Warn("read raw", "err", err, "image", id)
		writeJSON(w, http.StatusNotFound, map[string]any{"error": "not_found", "message": "Image bytes unavailable"})
		return
	}
	if mime == "" {
		mime = "application/octet-stream"
	}
	w.Header().Set("Content-Type", mime)
	w.Header().Set("Cache-Control", "private, no-store, max-age=0")
	w.Header().Set("Pragma", "no-cache")
	w.Header().Set("Content-Length", strconv.Itoa(len(data)))
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}

func parseUpload(w http.ResponseWriter, r *http.Request, maxBytes int64) (*UploadInput, *ValidationError) {
	r.Body = http.MaxBytesReader(w, r.Body, maxBytes)
	if err := r.ParseMultipartForm(8 << 20); err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			return nil, &ValidationError{Code: "validation_failed", Message: "Contribution rejected",
				Fields: map[string]string{"file": fmt.Sprintf("must be at most %d MB", config.ImageMaxUploadMB)}}
		}
		return nil, &ValidationError{Code: "validation_failed", Message: "Expected multipart/form-data", Fields: map[string]string{"file": "invalid multipart body"}}
	}
	defer func() {
		if r.MultipartForm != nil {
			_ = r.MultipartForm.RemoveAll()
		}
	}()

	in := &UploadInput{
		Author:          r.FormValue("author"),
		PlaceName:       r.FormValue("place_name"),
		SourceType:      r.FormValue("source_type"),
		SourceURL:       r.FormValue("source_url"),
		EvidenceNotes:   r.FormValue("evidence_notes"),
		Difficulty:      r.FormValue("difficulty"),
		RightsConfirmed: parseBool(r.FormValue("rights_confirmed")),
	}
	file, header, err := r.FormFile("file")
	if err != nil {
		return nil, &ValidationError{Code: "validation_failed", Message: "Contribution rejected",
			Fields: map[string]string{"file": "an image file is required"}}
	}
	defer file.Close()
	in.FileName = header.Filename
	raw, err := io.ReadAll(file)
	if err != nil {
		return nil, &ValidationError{Code: "validation_failed", Message: "Contribution rejected",
			Fields: map[string]string{"file": "could not read uploaded file"}}
	}
	in.Raw = raw

	fields := map[string]string{}
	parseFloatField(fields, "true_lat", r.FormValue("true_lat"), &in.TrueLat)
	parseFloatField(fields, "true_lng", r.FormValue("true_lng"), &in.TrueLng)
	parseIntField(fields, "true_year", r.FormValue("true_year"), &in.TrueYear)
	parseIntField(fields, "wilaya", r.FormValue("wilaya"), &in.Wilaya)
	if len(fields) > 0 {
		return nil, &ValidationError{Code: "validation_failed", Message: "Contribution rejected", Fields: fields}
	}
	return in, nil
}

func parseFloatField(fields map[string]string, name, raw string, dst *float64) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		fields[name] = "is required"
		return
	}
	v, err := strconv.ParseFloat(raw, 64)
	if err != nil {
		fields[name] = "must be a number"
		return
	}
	*dst = v
}

func parseIntField(fields map[string]string, name, raw string, dst *int) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		fields[name] = "is required"
		return
	}
	v, err := strconv.Atoi(raw)
	if err != nil {
		fields[name] = "must be an integer"
		return
	}
	*dst = v
}

func parseBool(raw string) bool {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "true", "1", "t", "on", "yes":
		return true
	}
	return false
}

func (h *Handler) allowUpload(ip string) bool {
	if ip == "" {
		return true
	}
	now := h.clockNow()
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.hits == nil {
		h.hits = make(map[string][]time.Time)
	}
	cutoff := now.Add(-time.Minute)
	list := h.hits[ip]
	keep := list[:0]
	for _, ts := range list {
		if ts.After(cutoff) {
			keep = append(keep, ts)
		}
	}
	keep = append(keep, now)
	h.hits[ip] = keep
	return len(keep) <= 20
}

func (h *Handler) clockNow() time.Time {
	if h.now != nil {
		return h.now()
	}
	return time.Now()
}

func clientIP(r *http.Request) string {
	if host, _, err := net.SplitHostPort(r.RemoteAddr); err == nil {
		return host
	}
	return r.RemoteAddr
}

func writeValidation(w http.ResponseWriter, v *ValidationError) {
	status := http.StatusUnprocessableEntity
	if v.Code == "internal" {
		status = http.StatusInternalServerError
	}
	writeJSON(w, status, v)
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
