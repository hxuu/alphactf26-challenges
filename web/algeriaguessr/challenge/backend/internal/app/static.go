package app

import (
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
)

// spa serves the built Vite app with history fallback. Hashed assets are
// cached aggressively; index.html is always revalidated.
type spaHandler struct {
	dir string
}

func (s *spaHandler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		http.NotFound(w, r)
		return
	}
	urlPath := path.Clean("/" + r.URL.Path)
	rel := strings.TrimPrefix(urlPath, "/")
	if rel == "" || rel == "." {
		s.serveIndex(w, r)
		return
	}
	full := filepath.Join(s.dir, filepath.FromSlash(rel))
	if !within(s.dir, full) {
		http.NotFound(w, r)
		return
	}
	if fi, err := os.Stat(full); err == nil && !fi.IsDir() {
		if strings.HasPrefix(urlPath, "/assets/") {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		} else {
			w.Header().Set("Cache-Control", "no-cache")
		}
		http.ServeFile(w, r, full)
		return
	}
	if strings.HasPrefix(urlPath, "/assets/") {
		http.NotFound(w, r)
		return
	}
	s.serveIndex(w, r)
}

func (s *spaHandler) serveIndex(w http.ResponseWriter, r *http.Request) {
	index := filepath.Join(s.dir, "index.html")
	f, err := os.Open(index)
	if err != nil {
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		w.WriteHeader(http.StatusServiceUnavailable)
		_, _ = w.Write([]byte("AlgeriaGuessr API is up, but the frontend build is missing. Run `npm run build` in frontend/ or use the Docker image.\n"))
		return
	}
	defer f.Close()
	fi, err := f.Stat()
	if err != nil {
		http.Error(w, "frontend unavailable", http.StatusServiceUnavailable)
		return
	}
	w.Header().Set("Cache-Control", "no-cache")
	http.ServeContent(w, r, "index.html", fi.ModTime(), f)
}

func within(base, target string) bool {
	rel, err := filepath.Rel(base, target)
	if err != nil {
		return false
	}
	return rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator))
}
