package media

import (
	"bytes"
	"errors"
	"fmt"
	"image"
	"image/jpeg"
	"io"
	"path/filepath"
	"strings"

	"algeriaguessr/internal/config"

	"github.com/disintegration/imaging"
	_ "golang.org/x/image/webp" // registers the pure-Go WebP decoder
)

// ErrUnsupportedFormat is returned for anything that is not a decodable
// JPEG/PNG/WebP image.
var ErrUnsupportedFormat = errors.New("unsupported image format")

// ErrTooSmall is returned when the long edge is below IMAGE_MIN_RAW_EDGE_PX.
var ErrTooSmall = fmt.Errorf("image long edge must be at least %d px", config.ImageMinRawEdgePx)

// ErrTooManyPixels blocks decompression bombs before a full decode. This is a
// defensive infrastructure limit, not a game rule; 50 MP covers every current
// phone camera while keeping one decode comfortably bounded.
var ErrTooManyPixels = errors.New("image dimensions are too large")

const maxDecodedPixels = 50_000_000

// Decoded is a validated upload kept in memory for hashing and flag checks.
type Decoded struct {
	Image    image.Image
	Format   string
	MimeType string
	Width    int
	Height   int
}

func (d *Decoded) LongEdge() int { return maxInt(d.Width, d.Height) }

// AllowedImageExt reports whether the multipart filename extension is accepted.
func AllowedImageExt(name string) bool {
	switch strings.ToLower(filepath.Ext(name)) {
	case ".jpg", ".jpeg", ".png", ".webp":
		return true
	}
	return false
}

// SniffMimeType detects the container from magic bytes.
func SniffMimeType(raw []byte) string {
	if len(raw) < 12 {
		return ""
	}
	if raw[0] == 0xFF && raw[1] == 0xD8 && raw[2] == 0xFF {
		return "image/jpeg"
	}
	if string(raw[1:4]) == "PNG" && raw[4] == 0x0D && raw[5] == 0x0A {
		return "image/png"
	}
	if string(raw[0:4]) == "RIFF" && string(raw[8:12]) == "WEBP" {
		return "image/webp"
	}
	return ""
}

// DecodeUpload fully decodes an upload, rejecting corrupt bytes and formats
// outside JPEG/PNG/WebP.
func DecodeUpload(raw []byte) (*Decoded, error) {
	mime := SniffMimeType(raw)
	if mime == "" {
		return nil, ErrUnsupportedFormat
	}
	if err := checkDecodedPixels(raw); err != nil {
		return nil, err
	}
	img, err := imaging.Decode(bytes.NewReader(raw), imaging.AutoOrientation(true))
	if err != nil {
		return nil, fmt.Errorf("decode image: %w", ErrUnsupportedFormat)
	}
	b := img.Bounds()
	if b.Dx() <= 0 || b.Dy() <= 0 {
		return nil, ErrUnsupportedFormat
	}
	return &Decoded{
		Image:    img,
		Format:   imageFormatName(mime),
		MimeType: mime,
		Width:    b.Dx(),
		Height:   b.Dy(),
	}, nil
}

// ValidateRawDimensions enforces the hard 1200 px long-edge minimum.
func ValidateRawDimensions(d *Decoded) error {
	if d.LongEdge() < config.ImageMinRawEdgePx {
		return ErrTooSmall
	}
	return nil
}

// Processed is the metadata-free served image plus its summary thumbnail.
type Processed struct {
	Served      []byte
	Thumb       []byte
	Width       int
	Height      int
	ThumbWidth  int
	ThumbHeight int
	Quality     int
}

// ProcessImage re-decodes the raw bytes (never trusting earlier metadata),
// strips every metadata block by re-encoding clean JPEG pixels, enforces the
// 1920 px long edge and the 600 kB served-size ceiling, and produces a 480 px
// thumbnail.
func ProcessImage(raw []byte) (*Processed, error) {
	if err := checkDecodedPixels(raw); err != nil {
		return nil, err
	}
	img, err := imaging.Decode(bytes.NewReader(raw), imaging.AutoOrientation(true))
	if err != nil {
		return nil, fmt.Errorf("re-decode: %w", err)
	}
	served := fitLongEdge(img, config.ImageLongEdgePx)
	servedBytes, q, err := encodeUnderLimit(served, config.ImageMaxServedKB*1024)
	if err != nil {
		return nil, err
	}
	thumb := fitLongEdge(img, 480)
	thumbBytes, err := encodeJPEG(thumb, 80)
	if err != nil {
		return nil, err
	}
	width, height := imageDimensions(servedBytes, served.Bounds())
	thumbW, thumbH := imageDimensions(thumbBytes, thumb.Bounds())
	return &Processed{
		Served: servedBytes, Thumb: thumbBytes,
		Width: width, Height: height, ThumbWidth: thumbW, ThumbHeight: thumbH,
		Quality: q,
	}, nil
}

func imageDimensions(encoded []byte, fallback image.Rectangle) (int, int) {
	if cfg, _, err := image.DecodeConfig(bytes.NewReader(encoded)); err == nil && cfg.Width > 0 && cfg.Height > 0 {
		return cfg.Width, cfg.Height
	}
	return fallback.Dx(), fallback.Dy()
}

// DecodeConfig reports the pixel dimensions of encoded image bytes without a
// full decode (used for the served round image metadata).
func DecodeConfig(raw []byte) (int, int, error) {
	cfg, _, err := image.DecodeConfig(bytes.NewReader(raw))
	if err != nil {
		return 0, 0, err
	}
	return cfg.Width, cfg.Height, nil
}

// fitLongEdge downscales so the longer side is at most px. Smaller images are
// left at their original size (never upscaled) so served resolution is honest.
func fitLongEdge(img image.Image, px int) image.Image {
	b := img.Bounds()
	w, h := b.Dx(), b.Dy()
	long := maxInt(w, h)
	if long <= px {
		return img
	}
	if w >= h {
		return imaging.Resize(img, px, 0, imaging.Lanczos)
	}
	return imaging.Resize(img, 0, px, imaging.Lanczos)
}

func encodeUnderLimit(img image.Image, maxBytes int) ([]byte, int, error) {
	for q := 85; q >= 30; q -= 5 {
		b, err := encodeJPEG(img, q)
		if err != nil {
			return nil, 0, err
		}
		if len(b) <= maxBytes {
			return b, q, nil
		}
	}
	// Extremely detailed images can still exceed the ceiling at quality 30.
	// Downscale progressively until it fits; this keeps the hard limit real.
	cur := img
	for i := 0; i < 6; i++ {
		b := cur.Bounds()
		w, h := b.Dx(), b.Dy()
		if w < 640 && h < 640 {
			break
		}
		if w >= h {
			cur = imaging.Resize(cur, int(float64(w)*0.85), 0, imaging.Lanczos)
		} else {
			cur = imaging.Resize(cur, 0, int(float64(h)*0.85), imaging.Lanczos)
		}
		out, err := encodeJPEG(cur, 60)
		if err != nil {
			return nil, 0, err
		}
		if len(out) <= maxBytes {
			return out, 60, nil
		}
	}
	return nil, 0, fmt.Errorf("could not encode served image under %d bytes", maxBytes)
}

func encodeJPEG(img image.Image, quality int) ([]byte, error) {
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, img, &jpeg.Options{Quality: quality}); err != nil {
		return nil, fmt.Errorf("encode jpeg: %w", err)
	}
	return buf.Bytes(), nil
}

// DecodeAndProcess is a convenience wrapper for tests and the approval path.
func DecodeAndProcess(r io.Reader) (*Processed, error) {
	raw, err := io.ReadAll(r)
	if err != nil {
		return nil, err
	}
	return ProcessImage(raw)
}

func checkDecodedPixels(raw []byte) error {
	cfg, _, err := image.DecodeConfig(bytes.NewReader(raw))
	if err != nil {
		return fmt.Errorf("decode config: %w", ErrUnsupportedFormat)
	}
	if cfg.Width <= 0 || cfg.Height <= 0 {
		return ErrUnsupportedFormat
	}
	if int64(cfg.Width)*int64(cfg.Height) > maxDecodedPixels {
		return ErrTooManyPixels
	}
	return nil
}

func imageFormatName(mime string) string {
	switch mime {
	case "image/jpeg":
		return "jpeg"
	case "image/png":
		return "png"
	case "image/webp":
		return "webp"
	}
	return mime
}

// ExtForMime returns the on-disk extension for a decoded upload.
func ExtForMime(mime string) string {
	switch mime {
	case "image/png":
		return ".png"
	case "image/webp":
		return ".webp"
	default:
		return ".jpg"
	}
}

func maxInt(a, b int) int {
	if a > b {
		return a
	}
	return b
}
