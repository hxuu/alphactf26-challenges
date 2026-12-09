package media_test

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"algeriaguessr/internal/media"
	"algeriaguessr/internal/testsupport"
)

func TestParseExifGPSAndYear(t *testing.T) {
	raw := testsupport.MakeEXIFJPEG(t, 1400, 1200, 36.7538, 3.0588, 1962, "exif")
	info := media.ParseExif(raw)
	if !info.Present || !info.GPSPresent {
		t.Fatalf("expected EXIF with GPS, got %+v", info)
	}
	if diff := info.Lat - 36.7538; diff > 0.001 || diff < -0.001 {
		t.Errorf("lat = %v, want 36.7538", info.Lat)
	}
	if diff := info.Lng - 3.0588; diff > 0.001 || diff < -0.001 {
		t.Errorf("lng = %v, want 3.0588", info.Lng)
	}
	if info.Year != 1962 {
		t.Errorf("year = %d, want 1962", info.Year)
	}
	if !strings.Contains(info.DateTimeOriginal, "1962:06:15") {
		t.Errorf("DateTimeOriginal = %q", info.DateTimeOriginal)
	}
}

func TestParseExifOnPlainJPEG(t *testing.T) {
	raw := testsupport.EncodeJPEG(t, testsupport.PatternImage(1300, 1200, "plain"), 85)
	info := media.ParseExif(raw)
	if info.Present || info.GPSPresent || info.Year != 0 {
		t.Fatalf("plain JPEG must have no EXIF, got %+v", info)
	}
}

func TestParseExifSurvivesGarbage(t *testing.T) {
	cases := [][]byte{
		nil,
		{0xFF, 0xD8, 0xFF, 0xE1, 0x00, 0x08, 'E', 'x', 'i', 'f', 0, 0},
		append([]byte{0xFF, 0xD8, 0xFF, 0xE1, 0xFF, 0xFF}, bytes.Repeat([]byte{0x41}, 64)...),
	}
	for i, raw := range cases {
		_ = media.ParseExif(raw) // must never panic
		_ = i
	}
}

func TestProcessImageStripsMetadata(t *testing.T) {
	raw := testsupport.MakeEXIFJPEG(t, 2400, 1600, 36.7538, 3.0588, 1962, "strip")
	proc, err := media.ProcessImage(raw)
	if err != nil {
		t.Fatalf("process: %v", err)
	}
	if proc.Width != 1920 {
		t.Errorf("served width = %d, want 1920", proc.Width)
	}
	if long := func() int {
		l := proc.ThumbWidth
		if proc.ThumbHeight > l {
			l = proc.ThumbHeight
		}
		return l
	}(); long != 480 {
		t.Errorf("thumb long edge = %d, want 480", long)
	}
	if len(proc.Served) > 600*1024 {
		t.Errorf("served %d bytes exceeds 600 kB", len(proc.Served))
	}
	if hasAPP1(proc.Served) {
		t.Error("served JPEG still contains an APP1 segment")
	}
	if strings.Contains(string(proc.Served), "1962:06:15") {
		t.Error("served JPEG still contains DateTimeOriginal")
	}
	if info := media.ParseExif(proc.Served); info.Present || info.GPSPresent || info.Year != 0 {
		t.Errorf("served image still parses EXIF: %+v", info)
	}
}

func hasAPP1(jpeg []byte) bool {
	for i := 2; i+4 < len(jpeg); {
		if jpeg[i] != 0xFF {
			return false
		}
		marker := jpeg[i+1]
		if marker == 0xDA {
			return false
		}
		segLen := int(jpeg[i+2])<<8 | int(jpeg[i+3])
		if marker == 0xE1 {
			return true
		}
		i += 2 + segLen
	}
	return false
}

func TestHashesDistinguishImages(t *testing.T) {
	a := testsupport.PatternImage(400, 300, "left")
	b := testsupport.PatternImage(400, 300, "right")
	ha := media.ComputeHashes(a)
	hb := media.ComputeHashes(b)
	if ha.DHash == 0 && ha.PHash == 0 {
		t.Fatal("hash must not be all zero")
	}
	if ha.Distance(ha) != 0 {
		t.Fatal("identical images must have distance 0")
	}
	if d := ha.Distance(hb); d <= 6 {
		t.Fatalf("distinct images have distance %d, expected > 6", d)
	}
	roundTrip, ok := media.ParseHashes(ha.String())
	if !ok || roundTrip != ha {
		t.Fatalf("hash string round trip failed: %s", ha.String())
	}
}

func TestEncryptionRoundTripAndFixture(t *testing.T) {
	rk, err := media.NewRoundKey()
	if err != nil {
		t.Fatal(err)
	}
	if len(rk.Key) != 32 || len(rk.IV) != 12 {
		t.Fatalf("key/iv sizes: %d/%d", len(rk.Key), len(rk.IV))
	}
	plain := []byte("plaintext pixels")
	ct, err := media.SealRound(rk, plain)
	if err != nil {
		t.Fatal(err)
	}
	got, err := media.Open(rk.Key, rk.IV, ct)
	if err != nil || !bytes.Equal(got, plain) {
		t.Fatalf("decrypt: %v got=%q", err, got)
	}

	raw, err := os.ReadFile(filepath.Join("testdata", "webcrypto-fixture.json"))
	if err != nil {
		t.Fatal(err)
	}
	var fixture struct {
		Key        string `json:"key_b64_std"`
		IV         string `json:"iv_b64_std"`
		Ciphertext string `json:"ciphertext_b64_std"`
		Plaintext  string `json:"plaintext_b64_std"`
	}
	if err := json.Unmarshal(raw, &fixture); err != nil {
		t.Fatal(err)
	}
	key, _ := base64.StdEncoding.DecodeString(fixture.Key)
	iv, _ := base64.StdEncoding.DecodeString(fixture.IV)
	want, _ := base64.StdEncoding.DecodeString(fixture.Plaintext)
	ct, _ = base64.StdEncoding.DecodeString(fixture.Ciphertext)
	got, err = media.Open(key, iv, ct)
	if err != nil || !bytes.Equal(got, want) {
		t.Fatalf("webcrypto fixture decrypt failed: %v", err)
	}
	if len(key) != 32 || len(iv) != 12 || len(ct) != len(want)+16 {
		t.Fatalf("fixture sizes key=%d iv=%d ct=%d want=%d", len(key), len(iv), len(ct), len(want))
	}
}

func TestSignedTokenBindingAndExpiry(t *testing.T) {
	signer, err := media.NewSigner("secret")
	if err != nil {
		t.Fatal(err)
	}
	url, exp := signer.RoundURL("team", "client-1", "team-01", "session-1", 3, 90)
	if !strings.HasPrefix(url, "/media/round/") {
		t.Fatalf("url = %q", url)
	}
	tok := strings.TrimPrefix(url, "/media/round/")
	decoded, err := signer.Verify(tok)
	if err != nil {
		t.Fatalf("verify: %v", err)
	}
	if decoded.ClientID != "client-1" || decoded.TeamID != "team-01" || decoded.SessionID != "session-1" || decoded.Round != 3 {
		t.Fatalf("binding lost: %+v", decoded)
	}
	if exp <= 0 {
		t.Fatal("expiry must be set")
	}
	// Tamper with one byte: the signature must fail.
	tampered := []byte(tok)
	tampered[2] ^= 0x01
	if _, err := signer.Verify(string(tampered)); err == nil {
		t.Fatal("tampered token accepted")
	}
	if media.RoundTTL(90) <= 0 || media.SummaryTTL().Seconds() != 600 {
		t.Fatal("unexpected TTL constants")
	}
}

func TestStoreTraversalRejected(t *testing.T) {
	store, err := media.NewStore(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	base, err := filepath.Abs(store.DataDir())
	if err != nil {
		t.Fatal(err)
	}
	for _, rel := range []string{"../etc/passwd", "/etc/passwd", "raw/../../x"} {
		abs, err := store.Resolve(rel)
		if err != nil {
			continue // rejecting outright is also safe
		}
		if abs != base && !strings.HasPrefix(abs, base+string(os.PathSeparator)) {
			t.Errorf("path %q resolved outside DATA_DIR: %s", rel, abs)
		}
	}
}
