package media

import (
	"context"
	"fmt"
	"io"
	"os"
	"path"
	"path/filepath"
	"strings"
	"time"

	"cloud.google.com/go/storage"
	"google.golang.org/api/option"
)

// Store owns the media layout for contributed images. Paths persisted in
// PostgreSQL are always relative to DATA_DIR (raw/, served/, thumbs/) so the
// same rows work with the local filesystem or a GCS bucket.
type Store struct {
	dataDir string
	now     func() int64
	gcs     *gcsBackend
}

type gcsBackend struct {
	client     *storage.Client
	bucket     *storage.BucketHandle
	publicBase string
	timeout    time.Duration
}

// NewStore creates the local filesystem store used by tests and local dev.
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

// NewGCSStore creates a bucket-backed store. The relative paths stored in
// PostgreSQL are mapped to flat public object names:
//
//	raw/<id>.<ext>    -> raw/<id>.<ext>
//	served/<id>.jpg   -> <id>.jpg
//	thumbs/<id>.jpg   -> thumb-<id>.jpg
//
// publicBase is the public URL prefix, e.g.
// https://storage.googleapis.com/time-guesser-challenge. When empty, the app
// keeps serving media through its own signed endpoints.
func NewGCSStore(bucketName, credentialsFile, publicBase string) (*Store, error) {
	if strings.TrimSpace(bucketName) == "" {
		return nil, fmt.Errorf("GCS bucket is empty")
	}
	opts := make([]option.ClientOption, 0, 1)
	if strings.TrimSpace(credentialsFile) != "" {
		opts = append(opts, option.WithCredentialsFile(credentialsFile))
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	client, err := storage.NewClient(ctx, opts...)
	if err != nil {
		return nil, fmt.Errorf("gcs client: %w", err)
	}
	return &Store{gcs: &gcsBackend{
		client:     client,
		bucket:     client.Bucket(bucketName),
		publicBase: strings.TrimRight(publicBase, "/"),
		timeout:    30 * time.Second,
	}}, nil
}

func (s *Store) DataDir() string { return s.dataDir }

// IsGCS reports whether the store is backed by a bucket.
func (s *Store) IsGCS() bool { return s.gcs != nil }

// SaveRaw writes the untouched upload under raw/<id><ext> and returns the
// relative path. Writes are atomic for the local store.
func (s *Store) SaveRaw(id, ext string, raw []byte) (string, error) {
	if ext == "" {
		ext = ".jpg"
	}
	if !strings.HasPrefix(ext, ".") {
		ext = "." + ext
	}
	rel := path.Join("raw", id+ext)
	if s.gcs != nil {
		if err := s.gcs.write(rel, raw, contentTypeForExt(ext), "private, no-store"); err != nil {
			return "", err
		}
		return rel, nil
	}
	if err := s.writeFile(rel, raw); err != nil {
		return "", err
	}
	return rel, nil
}

// SaveProcessed writes served/<id>.jpg and thumbs/<id>.jpg.
func (s *Store) SaveProcessed(id string, served, thumb []byte) (string, string, error) {
	servedRel := path.Join("served", id+".jpg")
	thumbRel := path.Join("thumbs", id+".jpg")
	if s.gcs != nil {
		if err := s.gcs.write(servedRel, served, "image/jpeg", "public, max-age=3600"); err != nil {
			return "", "", err
		}
		if err := s.gcs.write(thumbRel, thumb, "image/jpeg", "public, max-age=3600"); err != nil {
			return "", "", err
		}
		return servedRel, thumbRel, nil
	}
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
// traversal outside DATA_DIR. It is local-only.
func (s *Store) Resolve(rel string) (string, error) {
	if s.gcs != nil {
		return "", fmt.Errorf("media store is not local")
	}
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
	if s.gcs != nil {
		return s.gcs.read(rel)
	}
	abs, err := s.Resolve(rel)
	if err != nil {
		return nil, err
	}
	return os.ReadFile(abs)
}

// PublicURL returns the direct bucket URL for a persisted relative path, or
// an empty string when the store has no public base or is local.
func (s *Store) PublicURL(rel string) string {
	if s.gcs == nil || s.gcs.publicBase == "" || strings.TrimSpace(rel) == "" {
		return ""
	}
	return s.gcs.publicBase + "/" + s.gcs.key(rel)
}

// key maps the database path to the object name in the bucket.
func (g *gcsBackend) key(rel string) string {
	clean := path.Clean("/" + rel)
	rel = strings.TrimPrefix(clean, "/")
	switch {
	case strings.HasPrefix(rel, "served/"):
		return strings.TrimPrefix(rel, "served/")
	case strings.HasPrefix(rel, "thumbs/"):
		return "thumb-" + strings.TrimPrefix(rel, "thumbs/")
	default:
		return rel
	}
}

func (g *gcsBackend) write(rel string, data []byte, contentType, cacheControl string) error {
	ctx, cancel := context.WithTimeout(context.Background(), g.timeout)
	defer cancel()
	w := g.bucket.Object(g.key(rel)).NewWriter(ctx)
	w.ContentType = contentType
	w.CacheControl = cacheControl
	if _, err := w.Write(data); err != nil {
		_ = w.Close()
		return fmt.Errorf("gcs write %s: %w", g.key(rel), err)
	}
	if err := w.Close(); err != nil {
		return fmt.Errorf("gcs write %s: %w", g.key(rel), err)
	}
	return nil
}

func (g *gcsBackend) read(rel string) ([]byte, error) {
	ctx, cancel := context.WithTimeout(context.Background(), g.timeout)
	defer cancel()
	r, err := g.bucket.Object(g.key(rel)).NewReader(ctx)
	if err != nil {
		return nil, fmt.Errorf("gcs read %s: %w", g.key(rel), err)
	}
	defer r.Close()
	data, err := io.ReadAll(r)
	if err != nil {
		return nil, fmt.Errorf("gcs read %s: %w", g.key(rel), err)
	}
	return data, nil
}

func contentTypeForExt(ext string) string {
	switch strings.ToLower(ext) {
	case ".png":
		return "image/png"
	case ".webp":
		return "image/webp"
	default:
		return "image/jpeg"
	}
}
