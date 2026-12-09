package media

import (
	"encoding/hex"
	"fmt"
	"image"
	"image/color"
	"math"
	"sort"
	"strconv"
	"strings"

	"github.com/disintegration/imaging"
)

// Hashes holds the two 64-bit perceptual fingerprints computed on upload.
// The database stores them in one TEXT column using the canonical
// "dh:<16 hex>;ph:<16 hex>" form.
type Hashes struct {
	DHash uint64
	PHash uint64
}

func (h Hashes) String() string {
	var db, pb [8]byte
	putUint64(db[:], h.DHash)
	putUint64(pb[:], h.PHash)
	return "dh:" + hex.EncodeToString(db[:]) + ";ph:" + hex.EncodeToString(pb[:])
}

// ParseHashes accepts the canonical combined form and the legacy single-hex
// form (treated as dHash).
func ParseHashes(s string) (Hashes, bool) {
	s = strings.TrimSpace(s)
	if s == "" {
		return Hashes{}, false
	}
	var out Hashes
	var haveAny bool
	for _, part := range strings.Split(s, ";") {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		switch {
		case strings.HasPrefix(part, "dh:"):
			v, ok := parseHex64(part[3:])
			if !ok {
				return Hashes{}, false
			}
			out.DHash = v
			haveAny = true
		case strings.HasPrefix(part, "ph:"):
			v, ok := parseHex64(part[3:])
			if !ok {
				return Hashes{}, false
			}
			out.PHash = v
			haveAny = true
		default:
			v, ok := parseHex64(part)
			if !ok {
				return Hashes{}, false
			}
			out.DHash = v
			haveAny = true
		}
	}
	return out, haveAny
}

func parseHex64(s string) (uint64, bool) {
	b, err := hex.DecodeString(s)
	if err != nil || len(b) != 8 {
		return 0, false
	}
	return uint64(b[0])<<56 | uint64(b[1])<<48 | uint64(b[2])<<40 | uint64(b[3])<<32 |
		uint64(b[4])<<24 | uint64(b[5])<<16 | uint64(b[6])<<8 | uint64(b[7]), true
}

func putUint64(dst []byte, v uint64) {
	for i := 0; i < 8; i++ {
		dst[i] = byte(v >> (56 - 8*i))
	}
}

// Hamming returns the number of differing bits.
func Hamming(a, b uint64) int {
	return popcount(a ^ b)
}

func popcount(v uint64) int {
	n := 0
	for v != 0 {
		v &= v - 1
		n++
	}
	return n
}

// Distance returns the smaller of the two hash distances, so a near-duplicate
// caught by either fingerprint is flagged.
func (h Hashes) Distance(other Hashes) int {
	d := Hamming(h.DHash, other.DHash)
	if p := Hamming(h.PHash, other.PHash); p < d {
		d = p
	}
	return d
}

// ComputeHashes derives dHash (9x8 gradient) and pHash (32x32 DCT, low 8x8
// coefficients minus DC) from a decoded image.
func ComputeHashes(img image.Image) Hashes {
	return Hashes{
		DHash: computeDHash(img),
		PHash: computePHash(img),
	}
}

func computeDHash(img image.Image) uint64 {
	small := imaging.Resize(img, 9, 8, imaging.Lanczos)
	var bits uint64
	idx := 0
	for y := 0; y < 8; y++ {
		for x := 0; x < 8; x++ {
			a := luminance(small.At(x, y))
			b := luminance(small.At(x+1, y))
			if b > a {
				bits |= 1 << uint(63-idx)
			}
			idx++
		}
	}
	return bits
}

func computePHash(img image.Image) uint64 {
	const n = 32
	small := imaging.Resize(img, n, n, imaging.Lanczos)
	vals := make([]float64, 0, n*n)
	for y := 0; y < n; y++ {
		for x := 0; x < n; x++ {
			vals = append(vals, luminance(small.At(x, y)))
		}
	}
	// Precompute cosine tables.
	var cos [n][8]float64
	for x := 0; x < n; x++ {
		for u := 0; u < 8; u++ {
			cos[x][u] = math.Cos(float64(2*x+1) * float64(u) * math.Pi / float64(2*n))
		}
	}
	coeff := make([]float64, 0, 64)
	for u := 0; u < 8; u++ {
		for v := 0; v < 8; v++ {
			var sum float64
			for y := 0; y < n; y++ {
				for x := 0; x < n; x++ {
					sum += vals[y*n+x] * cos[x][u] * cos[y][v]
				}
			}
			coeff = append(coeff, sum)
		}
	}
	// Skip the DC coefficient when taking the median.
	rest := make([]float64, 0, 63)
	for i := 1; i < len(coeff); i++ {
		rest = append(rest, coeff[i])
	}
	sort.Float64s(rest)
	median := rest[len(rest)/2]
	var bits uint64
	idx := 0
	for i := 1; i < len(coeff); i++ {
		if coeff[i] > median {
			bits |= 1 << uint(63-idx)
		}
		idx++
	}
	return bits
}

func luminance(c color.Color) float64 {
	r, g, b, _ := c.RGBA()
	// Rec. 601 luma from 16-bit channels.
	return 0.299*float64(r>>8) + 0.587*float64(g>>8) + 0.114*float64(b>>8)
}

// NearDuplicate finds the closest existing hash within maxDistance. It returns
// the matching id, distance and true when a duplicate is found.
func NearDuplicate(h Hashes, existing map[string]Hashes, maxDistance int) (string, int, bool) {
	bestID := ""
	bestDist := maxDistance + 1
	for id, other := range existing {
		d := h.Distance(other)
		if d < bestDist {
			bestDist = d
			bestID = id
		}
	}
	if bestID != "" && bestDist <= maxDistance {
		return bestID, bestDist, true
	}
	return "", 0, false
}

// String renders a hash as hex for logs/tests.
func (h Hashes) Hex() string {
	return fmt.Sprintf("%016x/%016x", h.DHash, h.PHash)
}

// Uint64FromHex is a tiny helper used by tests.
func Uint64FromHex(s string) (uint64, error) {
	v, err := strconv.ParseUint(strings.TrimSpace(s), 16, 64)
	return v, err
}
