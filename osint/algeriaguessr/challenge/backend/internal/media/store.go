package media

import (
	"fmt"
	"os"
	"path"
	"path/filepath"
	"strings"
)

// Store owns the DATA_DIR layout for contributed images. Paths persisted in
// PostgreSQL are always relative to DATA_DIR so the volume can move between
// hosts (Docker, local, rCTF VM) without rewriting rows.
type Store struct {
	dataDir string
	now     func() int64
}

func NewStore(dataDir string) (*Store, error) {
	if strings.TrimSpace(dataDir) == "" {
		return nil, fmt.Errorf("DATA_DIR is empty")
	}
	for _, sub := range []string{"raw", "served", "thumbs"} {
		if err := os.MkdirAll(filepath.Join(dataDir, sub), 0o755); err != nil {
			return nil, fmt.Errorf("create %s dir: %w", sub, err)
		}
	}
	return &Store{dataDir: dataDir}, nil
}

func (s *Store) DataDir() string { return s.dataDir }

// SaveRaw writes the untouched upload under raw/<id><ext> and returns the
// relative path. Writes are atomic (temp file + rename).
func (s *Store) SaveRaw(id, ext string, raw []byte) (string, error) {
	if ext == "" {
		ext = ".jpg"
	}
	if !strings.HasPrefix(ext, ".") {
		ext = "." + ext
	}
	rel := path.Join("raw", id+ext)
	if err := s.writeFile(rel, raw); err != nil {
		return "", err
	}
	return rel, nil
}

// SaveProcessed writes served/<id>.jpg and thumbs/<id>.jpg.
func (s *Store) SaveProcessed(id string, served, thumb []byte) (string, string, error) {
	servedRel := path.Join("served", id+".jpg")
	thumbRel := path.Join("thumbs", id+".jpg")
	if err := s.writeFile(servedRel, served); err != nil {
		return "", "", err
	}
	if err := s.writeFile(thumbRel, thumb); err != nil {
		return "", "", err
	}
	return servedRel, thumbRel, nil
}

func (s *Store) writeFile(rel string, data []byte) error {
	abs, err := s.Resolve(rel)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(abs), 0o755); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(abs), ".upload-*")
	if err != nil {
		return err
	}
	tmpName := tmp.Name()
	defer os.Remove(tmpName)
	if _, err := tmp.Write(data); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Sync(); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmpName, abs)
}

// Resolve turns a persisted relative path into an absolute path, refusing
// traversal outside DATA_DIR.
func (s *Store) Resolve(rel string) (string, error) {
	clean := path.Clean("/" + rel)
	rel = strings.TrimPrefix(clean, "/")
	if rel == "" || rel == "." || strings.HasPrefix(rel, "..") {
		return "", fmt.Errorf("invalid media path %q", rel)
	}
	abs := filepath.Join(s.dataDir, filepath.FromSlash(rel))
	baseAbs, err := filepath.Abs(s.dataDir)
	if err != nil {
		return "", err
	}
	targetAbs, err := filepath.Abs(abs)
	if err != nil {
		return "", err
	}
	if targetAbs != baseAbs && !strings.HasPrefix(targetAbs, baseAbs+string(filepath.Separator)) {
		return "", fmt.Errorf("media path escapes DATA_DIR")
	}
	return targetAbs, nil
}

// ReadFile reads a persisted relative media path.
func (s *Store) ReadFile(rel string) ([]byte, error) {
	abs, err := s.Resolve(rel)
	if err != nil {
		return nil, err
	}
	return os.ReadFile(abs)
}
