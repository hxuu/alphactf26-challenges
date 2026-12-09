package media

import (
	"encoding/binary"
	"math"
	"strings"
)

// ExifInfo is the subset of camera metadata the contribution pipeline cares
// about: embedded GPS position, the original capture date, and whether either
// was present at all.
type ExifInfo struct {
	Present          bool    `json:"present"`
	GPSPresent       bool    `json:"gps_present"`
	Lat              float64 `json:"lat,omitempty"`
	Lng              float64 `json:"lng,omitempty"`
	DateTimeOriginal string  `json:"date_time_original,omitempty"`
	Year             int     `json:"year,omitempty"`
}

// ParseExif extracts GPS and DateTimeOriginal from a JPEG APP1/Exif segment,
// a PNG eXIf chunk or a WebP EXIF chunk. It is a small, defensive TIFF reader:
// every offset and count is bounds-checked so a hostile upload can never panic
// the server.
func ParseExif(raw []byte) ExifInfo {
	tiff := findTIFF(raw)
	if len(tiff) < 8 {
		return ExifInfo{}
	}
	t, ok := parseTIFF(tiff)
	if !ok {
		return ExifInfo{}
	}
	t.Present = true
	return t
}

func findTIFF(raw []byte) []byte {
	if len(raw) >= 2 && raw[0] == 0xFF && raw[1] == 0xD8 {
		return findJPEGExif(raw)
	}
	if len(raw) >= 8 && string(raw[1:4]) == "PNG" {
		return findPNGExif(raw)
	}
	if len(raw) >= 12 && string(raw[0:4]) == "RIFF" && string(raw[8:12]) == "WEBP" {
		return findWebPExif(raw)
	}
	return nil
}

func findJPEGExif(raw []byte) []byte {
	i := 2
	for i+4 <= len(raw) {
		if raw[i] != 0xFF {
			i++
			continue
		}
		marker := raw[i+1]
		// Standalone markers carry no length.
		if marker == 0xD8 || marker == 0xD9 || marker == 0x01 || (marker >= 0xD0 && marker <= 0xD7) {
			i += 2
			continue
		}
		if marker == 0xDA { // start of scan: no more metadata segments
			return nil
		}
		if i+4 > len(raw) {
			return nil
		}
		segLen := int(binary.BigEndian.Uint16(raw[i+2 : i+4]))
		if segLen < 2 || i+2+segLen > len(raw) {
			return nil
		}
		payload := raw[i+4 : i+2+segLen]
		if marker == 0xE1 && len(payload) >= 6 && string(payload[:6]) == "Exif\x00\x00" {
			return payload[6:]
		}
		i += 2 + segLen
	}
	return nil
}

func findPNGExif(raw []byte) []byte {
	i := 8
	for i+8 <= len(raw) {
		length := int(binary.BigEndian.Uint32(raw[i : i+4]))
		typ := string(raw[i+4 : i+8])
		if length < 0 || i+12+length > len(raw) {
			return nil
		}
		data := raw[i+8 : i+8+length]
		if typ == "eXIf" {
			if len(data) >= 6 && string(data[:6]) == "Exif\x00\x00" {
				return data[6:]
			}
			return data
		}
		if typ == "IEND" {
			return nil
		}
		i += 12 + length
	}
	return nil
}

func findWebPExif(raw []byte) []byte {
	i := 12
	for i+8 <= len(raw) {
		cc := string(raw[i : i+4])
		size := int(binary.LittleEndian.Uint32(raw[i+4 : i+8]))
		if size < 0 || i+8+size > len(raw) {
			return nil
		}
		data := raw[i+8 : i+8+size]
		if cc == "EXIF" {
			if len(data) >= 6 && string(data[:6]) == "Exif\x00\x00" {
				return data[6:]
			}
			return data
		}
		i += 8 + size
		if size%2 == 1 {
			i++ // RIFF chunks are word aligned
		}
	}
	return nil
}

type tiffEntry struct {
	tag    uint16
	typ    uint16
	count  uint32
	offset int // absolute offset of the value bytes (may point into inline slot)
	inline []byte
	order  binary.ByteOrder
	data   []byte
}

func parseTIFF(tiff []byte) (ExifInfo, bool) {
	var order binary.ByteOrder
	switch string(tiff[0:2]) {
	case "II":
		order = binary.LittleEndian
	case "MM":
		order = binary.BigEndian
	default:
		return ExifInfo{}, false
	}
	if order.Uint16(tiff[2:4]) != 42 {
		return ExifInfo{}, false
	}
	ifd0 := int(order.Uint32(tiff[4:8]))
	entries, ok := readIFD(tiff, order, ifd0)
	if !ok {
		return ExifInfo{}, false
	}
	var info ExifInfo
	var exifOff, gpsOff int
	for _, e := range entries {
		switch e.tag {
		case 0x8769:
			exifOff = int(readUint32(e))
		case 0x8825:
			gpsOff = int(readUint32(e))
		case 0x0132:
			if s := readASCII(e); s != "" {
				info.DateTimeOriginal = s
				info.Year = yearFromEXIF(s)
			}
		}
	}
	if exifOff > 0 {
		if exifEntries, ok := readIFD(tiff, order, exifOff); ok {
			for _, e := range exifEntries {
				if e.tag == 0x9003 {
					if s := readASCII(e); s != "" {
						info.DateTimeOriginal = s
						info.Year = yearFromEXIF(s)
					}
				}
			}
		}
	}
	if gpsOff > 0 {
		if gpsEntries, ok := readIFD(tiff, order, gpsOff); ok {
			var latRef, lngRef string
			var lat, lng float64
			var haveLat, haveLng bool
			for _, e := range gpsEntries {
				switch e.tag {
				case 1:
					latRef = readASCII(e)
				case 2:
					lat, haveLat = readRationalDegrees(e)
				case 3:
					lngRef = readASCII(e)
				case 4:
					lng, haveLng = readRationalDegrees(e)
				}
			}
			if haveLat && haveLng {
				if strings.EqualFold(latRef, "S") {
					lat = -lat
				}
				if strings.EqualFold(lngRef, "W") {
					lng = -lng
				}
				if lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 {
					info.GPSPresent = true
					info.Lat = lat
					info.Lng = lng
				}
			}
		}
	}
	return info, true
}

func readIFD(tiff []byte, order binary.ByteOrder, off int) ([]tiffEntry, bool) {
	if off < 8 || off+2 > len(tiff) {
		return nil, false
	}
	n := int(order.Uint16(tiff[off : off+2]))
	if n < 0 || n > 512 {
		return nil, false
	}
	base := off + 2
	if base+n*12 > len(tiff) {
		return nil, false
	}
	entries := make([]tiffEntry, 0, n)
	for i := 0; i < n; i++ {
		p := base + i*12
		e := tiffEntry{
			tag:   order.Uint16(tiff[p : p+2]),
			typ:   order.Uint16(tiff[p+2 : p+4]),
			count: order.Uint32(tiff[p+4 : p+8]),
			order: order,
			data:  tiff,
		}
		size := typeSize(e.typ)
		if size == 0 {
			continue
		}
		total := uint64(size) * uint64(e.count)
		if total > uint64(len(tiff)) {
			continue
		}
		if total <= 4 {
			e.offset = p + 8
			e.inline = tiff[p+8 : p+8+int(total)]
		} else {
			vo := uint64(order.Uint32(tiff[p+8 : p+12]))
			if vo+total > uint64(len(tiff)) {
				continue
			}
			e.offset = int(vo)
		}
		entries = append(entries, e)
	}
	return entries, true
}

func typeSize(typ uint16) int {
	switch typ {
	case 1, 2, 6, 7: // BYTE, ASCII, SBYTE, UNDEFINED
		return 1
	case 3, 8: // SHORT, SSHORT
		return 2
	case 4, 9, 11: // LONG, SLONG, FLOAT
		return 4
	case 5, 10, 12: // RATIONAL, SRATIONAL, DOUBLE
		return 8
	default:
		return 0
	}
}

func (e tiffEntry) bytes() []byte {
	if e.inline != nil {
		return e.inline
	}
	if e.data == nil || e.offset < 0 {
		return nil
	}
	n := int(e.count) * typeSize(e.typ)
	if e.offset+n > len(e.data) {
		return nil
	}
	return e.data[e.offset : e.offset+n]
}

func readASCII(e tiffEntry) string {
	b := e.bytes()
	if len(b) == 0 {
		return ""
	}
	if i := indexByte(b, 0); i >= 0 {
		b = b[:i]
	}
	return strings.TrimSpace(string(b))
}

func readUint32(e tiffEntry) uint32 {
	b := e.bytes()
	if len(b) < 4 {
		return 0
	}
	return e.order.Uint32(b[:4])
}

func readRationalDegrees(e tiffEntry) (float64, bool) {
	b := e.bytes()
	if len(b) < 24 || e.count < 3 {
		return 0, false
	}
	vals := make([]float64, 3)
	for i := 0; i < 3; i++ {
		num := e.order.Uint32(b[i*8 : i*8+4])
		den := e.order.Uint32(b[i*8+4 : i*8+8])
		if den == 0 {
			return 0, false
		}
		vals[i] = float64(num) / float64(den)
	}
	deg := vals[0] + vals[1]/60 + vals[2]/3600
	if math.IsNaN(deg) || math.IsInf(deg, 0) || deg < 0 || deg > 180 {
		return 0, false
	}
	return deg, true
}

func yearFromEXIF(s string) int {
	// Canonical form "YYYY:MM:DD HH:MM:SS"; accept the first four digits.
	if len(s) < 4 {
		return 0
	}
	y := 0
	for i := 0; i < 4; i++ {
		c := s[i]
		if c < '0' || c > '9' {
			return 0
		}
		y = y*10 + int(c-'0')
	}
	if y < 1800 || y > 2200 {
		return 0
	}
	return y
}

func indexByte(b []byte, c byte) int {
	for i := range b {
		if b[i] == c {
			return i
		}
	}
	return -1
}
