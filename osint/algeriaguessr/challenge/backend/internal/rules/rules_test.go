package rules

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strconv"
	"testing"
)

// vectors mirrors spec/test-vectors.json. The file is frozen and byte-identical
// to spec/test-vectors.json (enforced by scripts/verify-contracts.sh).
type vectors struct {
	SpecVersion string `json:"spec_version"`
	Haversine   map[string]struct {
		DistanceKm float64 `json:"distance_km"`
		LocPts     int     `json:"loc_pts"`
	} `json:"haversine_km"`
	DistanceFormat      map[string]string `json:"distance_format"`
	LocationPoints150Km map[string]int    `json:"location_points_150km"`
	YearPoints          map[string]int    `json:"year_points"`
	SessionCTF          []struct {
		Description   string `json:"description"`
		Budget        int    `json:"budget"`
		K             []int  `json:"k"`
		Bases         []int  `json:"bases"`
		TeamT2        int    `json:"team_t2"`
		MaxPossibleT2 int    `json:"max_possible_t2"`
		CTFPts        int    `json:"ctf_pts"`
	} `json:"session_ctf_conversion"`
}

func loadVectors(t *testing.T) vectors {
	t.Helper()
	raw, err := os.ReadFile(filepath.Join("testdata", "test-vectors.json"))
	if err != nil {
		t.Fatalf("read vectors: %v", err)
	}
	var v vectors
	if err := json.Unmarshal(raw, &v); err != nil {
		t.Fatalf("parse vectors: %v", err)
	}
	if v.SpecVersion != "2.0" {
		t.Fatalf("unexpected spec version %q", v.SpecVersion)
	}
	return v
}

func TestSpecLocationPoints(t *testing.T) {
	v := loadVectors(t)
	if len(v.LocationPoints150Km) == 0 {
		t.Fatal("no location vectors")
	}
	for k, want := range v.LocationPoints150Km {
		d, err := strconv.ParseFloat(k, 64)
		if err != nil {
			t.Fatalf("bad vector key %q: %v", k, err)
		}
		if got := LocationPoints(d); got != want {
			t.Errorf("LocationPoints(%s) = %d, want %d", k, got, want)
		}
	}
}

func TestSpecYearPoints(t *testing.T) {
	v := loadVectors(t)
	if len(v.YearPoints) == 0 {
		t.Fatal("no year vectors")
	}
	for k, want := range v.YearPoints {
		dy, err := strconv.Atoi(k)
		if err != nil {
			t.Fatalf("bad vector key %q: %v", k, err)
		}
		if got := YearPoints(dy); got != want {
			t.Errorf("YearPoints(%s) = %d, want %d", k, got, want)
		}
	}
}

func TestSpecHaversine(t *testing.T) {
	v := loadVectors(t)
	// Coordinates come from the acceptance document; exact distances are the
	// machine-readable vectors above (rounded to 0.1 km, tolerance 0.2 km).
	algiers := [2]float64{36.7538, 3.0588}
	blida := [2]float64{36.4703, 2.8277}
	oran := [2]float64{35.6971, -0.6308}
	sba := [2]float64{35.1897, -0.6414}
	tizi := [2]float64{36.7143, 4.0466}
	checks := []struct {
		name string
		a, b [2]float64
	}{
		{"same_point", algiers, algiers},
		{"algiers_blida", algiers, blida},
		{"oran_sba", oran, sba},
		{"algiers_tizi_ouzou", algiers, tizi},
		{"algiers_oran", algiers, oran},
	}
	for _, c := range checks {
		got := HaversineKm(c.a[0], c.a[1], c.b[0], c.b[1])
		if got != got || got < 0 {
			t.Fatalf("%s: distance is not finite: %v", c.name, got)
		}
		want, ok := v.Haversine[c.name]
		if !ok {
			t.Fatalf("missing vector %q", c.name)
		}
		if diff := got - want.DistanceKm; diff > 0.2 || diff < -0.2 {
			t.Errorf("%s: distance %.3f, want %.1f +/- 0.2", c.name, got, want.DistanceKm)
		}
		if gotPts := LocationPoints(got); gotPts != want.LocPts {
			t.Errorf("%s: loc points %d, want %d (distance %.3f)", c.name, gotPts, want.LocPts, got)
		}
	}
}

func TestAntipodalNeverNaN(t *testing.T) {
	if got := HaversineKm(0, 0, 0, 180); got <= 0 || got != got {
		t.Fatalf("antipodal distance must be finite and positive, got %v", got)
	}
	if got := HaversineKm(-89.999, -179.999, 89.999, 179.999); got != got {
		t.Fatal("NaN distance near antipodal point")
	}
	// Same point exactly zero.
	if got := HaversineKm(36.7538, 3.0588, 36.7538, 3.0588); got != 0 {
		t.Fatalf("same-point distance = %v, want 0", got)
	}
}

func TestSpecDistanceFormat(t *testing.T) {
	v := loadVectors(t)
	if len(v.DistanceFormat) == 0 {
		t.Fatal("no distance format vectors")
	}
	for k, want := range v.DistanceFormat {
		d, err := strconv.ParseFloat(k, 64)
		if err != nil {
			t.Fatalf("bad vector key %q: %v", k, err)
		}
		if got := FormatDistance(d); got != want {
			t.Errorf("FormatDistance(%s) = %q, want %q", k, got, want)
		}
	}
}

func TestSpecSessionCTFConversion(t *testing.T) {
	v := loadVectors(t)
	if len(v.SessionCTF) == 0 {
		t.Fatal("no session conversion vectors")
	}
	for _, tc := range v.SessionCTF {
		var rounds []RoundWeight
		teamT2 := 0
		for i, k := range tc.K {
			rounds = append(rounds, RoundWeight{Round: i + 1, K: k})
			base := 0
			if i < len(tc.Bases) {
				base = tc.Bases[i]
			}
			teamT2 += WeightedT2(base, k)
		}
		maxT2 := MaxPossibleT2(rounds)
		if teamT2 != tc.TeamT2 {
			t.Errorf("%s: computed team T2 %d, want %d", tc.Description, teamT2, tc.TeamT2)
		}
		if maxT2 != tc.MaxPossibleT2 {
			t.Errorf("%s: computed max T2 %d, want %d", tc.Description, maxT2, tc.MaxPossibleT2)
		}
		if got := SessionCTFPts(tc.Budget, teamT2, maxT2); got != tc.CTFPts {
			t.Errorf("%s: CTF pts %d, want %d", tc.Description, got, tc.CTFPts)
		}
	}
}

func TestVoidedRoundExcludedFromConversion(t *testing.T) {
	rounds := []RoundWeight{{1, 2, false}, {2, 2, false}, {3, 3, false}, {4, 4, true}}
	if got := MaxPossibleT2(rounds); got != 7000 {
		t.Fatalf("max possible T2 with round 4 voided = %d, want 7000", got)
	}
	t2 := map[int]int{1: 1600, 2: 1200, 3: 2100, 4: 3600}
	if got := TeamT2(rounds, t2); got != 4900 {
		t.Fatalf("team T2 with round 4 voided = %d, want 4900", got)
	}
	if got := SessionCTFPts(150, 4900, 7000); got != 105 {
		t.Fatalf("CTF pts = %d, want 105", got)
	}
}

func TestRoundHalfUpBoundaries(t *testing.T) {
	cases := map[float64]int{0: 0, 0.4: 0, 0.5: 1, 0.9: 1, 1.5: 2, 2.5: 3, 699.5: 700, 116.5: 117}
	for in, want := range cases {
		if got := RoundHalfUp(in); got != want {
			t.Errorf("RoundHalfUp(%v) = %d, want %d", in, got, want)
		}
	}
}

func TestFormatThousandsAndSign(t *testing.T) {
	if got := FormatThousands(8500); got != "8,500" {
		t.Errorf("FormatThousands(8500) = %q", got)
	}
	if got := FormatThousands(999); got != "999" {
		t.Errorf("FormatThousands(999) = %q", got)
	}
	if got := FormatSignedPoints(116); got != "+116" {
		t.Errorf("FormatSignedPoints(116) = %q", got)
	}
	if got := FormatSignedPoints(-10); got != "-10" {
		t.Errorf("FormatSignedPoints(-10) = %q", got)
	}
	if got := FormatSignedPoints(0); got != "0" {
		t.Errorf("FormatSignedPoints(0) = %q", got)
	}
}

func TestMultiplierValidation(t *testing.T) {
	for _, m := range []float64{1.0, 1.5, 2.0} {
		k, ok := KFromMultiplier(m)
		if !ok || k != int(m*2) {
			t.Errorf("multiplier %v -> k %d ok=%v", m, k, ok)
		}
	}
	for _, m := range []float64{0.5, 1.25, 3.0} {
		if _, ok := KFromMultiplier(m); ok {
			t.Errorf("multiplier %v must be rejected", m)
		}
	}
}

func TestLocationPointsWorldRadius(t *testing.T) {
	const radius = 5000.0
	cases := map[float64]int{
		0:    700,
		1:    700,
		500:  630,
		1000: 560,
		2500: 350,
		4999: 0,
		5000: 0,
		7500: 0,
	}
	for d, want := range cases {
		if got := LocationPointsForRadius(d, radius); got != want {
			t.Errorf("LocationPointsForRadius(%v, %v) = %d, want %d", d, radius, got, want)
		}
	}
}

func TestScoreGuessWithRadius(t *testing.T) {
	// Same point, 5 years off, k=2: loc 700 + year 225 = 925 base.
	got := ScoreGuessWithRadius(48.8566, 2.3522, 2005, 48.8566, 2.3522, 2000, 2, 5000)
	if got.LocPts != 700 || got.YearPts != 225 || got.Base != 925 || got.RoundT2 != 1850 {
		t.Fatalf("world-radius score = %+v", got)
	}
	// Paris to Tokyo is ~9,700 km: beyond the 5,000 km radius, so 0 location pts.
	far := ScoreGuessWithRadius(48.8566, 2.3522, 2000, 35.6762, 139.6503, 2000, 2, 5000)
	if far.LocPts != 0 || far.Base != 300 {
		t.Fatalf("far world-radius score = %+v", far)
	}
}
