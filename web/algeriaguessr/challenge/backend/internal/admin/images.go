package admin

import (
	"errors"
	"net/http"
	"strconv"

	"algeriaguessr/internal/contribute"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

// ServeImages lists the verification queue / READY pool.
func (s *Server) ServeImages(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	filter := contribute.AdminFilter{
		Status: q.Get("status"),
		Author: q.Get("author"),
		Region: q.Get("region"),
		Query:  q.Get("q"),
	}
	if v := q.Get("wilaya"); v != "" {
		filter.Wilaya, _ = strconv.Atoi(v)
	}
	images, err := s.Images.ListAdmin(r.Context(), filter)
	if err != nil {
		s.internal(w, "list images", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"images": images})
}

// ServeImage returns one full workbench row.
func (s *Server) ServeImage(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	img, err := s.Images.GetAdmin(r.Context(), id)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			writeErr(w, http.StatusNotFound, "not_found", "Image not found")
			return
		}
		s.internal(w, "get image", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"image": img})
}

// ServeImageFile streams raw/thumb/served bytes to an authenticated admin.
func (s *Server) ServeImageFile(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	kind := r.URL.Query().Get("kind")
	if kind == "" {
		kind = "raw"
	}
	rel, mime, err := s.Images.AdminFilePath(r.Context(), id, kind)
	if err != nil {
		writeErr(w, http.StatusNotFound, "file_not_found", err.Error())
		return
	}
	data, err := s.Images.Store.ReadFile(rel)
	if err != nil {
		writeErr(w, http.StatusNotFound, "file_not_found", "Image bytes unavailable")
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

type approveReq struct {
	AdminName  string   `json:"admin_name"`
	Reason     string   `json:"reason"`
	Note       string   `json:"note"`
	TrueLat    *float64 `json:"true_lat"`
	TrueLng    *float64 `json:"true_lng"`
	TrueYear   *int     `json:"true_year"`
	Wilaya     *int     `json:"wilaya"`
	PlaceName  *string  `json:"place_name"`
	Difficulty *string  `json:"difficulty"`
}

// ServeApprove processes the raw image (stripping metadata) and marks it READY.
func (s *Server) ServeApprove(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var req approveReq
	if !readBody(w, r, &req) {
		return
	}
	adminID, adminName := s.identity(r)
	if req.AdminName != "" {
		adminName = req.AdminName
	}
	reason := req.Reason
	if reason == "" {
		reason = req.Note
	}
	if reason == "" {
		reason = "Approved via verification workbench"
	}
	img, err := s.Images.Approve(r.Context(), id, adminName, req.Note, contribute.AdminPatch{
		TrueLat: req.TrueLat, TrueLng: req.TrueLng, TrueYear: req.TrueYear,
		Wilaya: req.Wilaya, PlaceName: req.PlaceName, Difficulty: req.Difficulty,
	})
	if err != nil {
		writeErr(w, http.StatusUnprocessableEntity, "approve_failed", err.Error())
		return
	}
	s.audit(r.Context(), adminID, "image_approve", id, reason, map[string]any{
		"admin_name": adminName, "author": img.Author, "reviewer_is_author": img.ReviewerIsAuthor,
	})
	s.event(r.Context(), "", adminID, "admin_image_approve", reason, map[string]any{"image_id": id, "admin_name": adminName})
	writeJSON(w, http.StatusOK, map[string]any{"image": img})
}

type rejectReq struct {
	AdminName string `json:"admin_name"`
	Note      string `json:"note"`
}

// ServeReject rejects a contribution with a mandatory author-visible note.
func (s *Server) ServeReject(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var req rejectReq
	if !readBody(w, r, &req) {
		return
	}
	if req.Note == "" {
		writeErr(w, http.StatusBadRequest, "note_required", "A reviewer note is required to reject")
		return
	}
	adminID, adminName := s.identity(r)
	if req.AdminName != "" {
		adminName = req.AdminName
	}
	img, err := s.Images.Reject(r.Context(), id, adminName, req.Note)
	if err != nil {
		writeErr(w, http.StatusUnprocessableEntity, "reject_failed", err.Error())
		return
	}
	s.audit(r.Context(), adminID, "image_reject", id, req.Note, map[string]any{"admin_name": adminName, "author": img.Author})
	s.event(r.Context(), "", adminID, "admin_image_reject", req.Note, map[string]any{"image_id": id, "admin_name": adminName})
	writeJSON(w, http.StatusOK, map[string]any{"image": img})
}

type retireReq struct {
	AdminName string `json:"admin_name"`
	Reason    string `json:"reason"`
}

// ServeRetire removes a READY image from the pool.
func (s *Server) ServeRetire(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var req retireReq
	if !readBody(w, r, &req) {
		return
	}
	if !s.requireReason(w, req.Reason) {
		return
	}
	adminID, adminName := s.identity(r)
	if req.AdminName != "" {
		adminName = req.AdminName
	}
	img, err := s.Images.Retire(r.Context(), id, adminName, req.Reason)
	if err != nil {
		writeErr(w, http.StatusUnprocessableEntity, "retire_failed", err.Error())
		return
	}
	s.audit(r.Context(), adminID, "image_retire", id, req.Reason, map[string]any{"admin_name": adminName})
	s.event(r.Context(), "", adminID, "admin_image_retire", req.Reason, map[string]any{"image_id": id, "admin_name": adminName})
	writeJSON(w, http.StatusOK, map[string]any{"image": img})
}

// ServePool returns the pool balance breakdown.
func (s *Server) ServePool(w http.ResponseWriter, r *http.Request) {
	pool, err := s.Images.PoolStats(r.Context())
	if err != nil {
		s.internal(w, "pool stats", err)
		return
	}
	writeJSON(w, http.StatusOK, pool)
}
