// Package rules implements every numeric rule of AlgeriaGuessr v2.0 exactly:
// Haversine distances, location/year scoring, rounding, distance formatting,
// doubled-integer round weights and the session CTF budget conversion.
//
// The constants come from the frozen config package; no number below is
// re-declared outside a test.
package rules

import (
	"math"
	"sort"
	"strconv"

	"algeriaguessr/internal/config"
	"algeriaguessr/internal/protocol"
)

// RoundHalfUp is floor(x + 0.5) for x >= 0. Every scoring value in the spec is
// non-negative, so negative inputs are clamped to zero to keep the definition
// total and deterministic.
func RoundHalfUp(x float64) int {
	if math.IsNaN(x) {
		return 0
	}
	if x <= 0 {
		return 0
	}
	return int(math.Floor(x + 0.5))
}

// HaversineKm returns the great-circle distance in kilometres between two
// points using EARTH_RADIUS_KM. The intermediate `a` is clamped to [0, 1] so
// antipodal points can never produce NaN.
func HaversineKm(lat1, lng1, lat2, lng2 float64) float64 {
	phi1 := lat1 * math.Pi / 180
	phi2 := lat2 * math.Pi / 180
	dPhi := (lat2 - lat1) * math.Pi / 180
	dLambda := (lng2 - lng1) * math.Pi / 180

	sinLat := math.Sin(dPhi / 2)
	sinLng := math.Sin(dLambda / 2)
	a := sinLat*sinLat + math.Cos(phi1)*math.Cos(phi2)*sinLng*sinLng
	a = clamp(a, 0, 1)
	d := 2 * config.EarthRadiusKm * math.Asin(math.Sqrt(a))
	if math.IsNaN(d) {
		return 0
	}
	return d
}

// LocationPointsForRadius is the linear location score:
// S_loc = round_half_up(700 * max(0, 1 - d/radius)).
//
// The world game uses a much larger radius than the spec's 150 km local
// default, so the falloff is parameterised; the 700-point maximum is unchanged.
func LocationPointsForRadius(distanceKm, radiusKm float64) int {
	if math.IsNaN(distanceKm) || distanceKm < 0 {
		return config.LocMaxPoints
	}
	if radiusKm <= 0 {
		radiusKm = config.LocRadiusKm
	}
	frac := 1 - distanceKm/radiusKm
	if frac < 0 {
		frac = 0
	}
	return RoundHalfUp(float64(config.LocMaxPoints) * frac)
}

// LocationPoints is S_loc = round_half_up(700 * max(0, 1 - d/150)) for the
// frozen local spec vectors.
func LocationPoints(distanceKm float64) int {
	return LocationPointsForRadius(distanceKm, config.LocRadiusKm)
}

// YearPoints is S_year = round_half_up(300 * max(0, 1 - |dy|/20)).
func YearPoints(yearDelta int) int {
	dy := yearDelta
	if dy < 0 {
		dy = -dy
	}
	if dy >= config.YearWindow {
		return 0
	}
	return RoundHalfUp(float64(config.YearMaxPoints) * (1 - float64(dy)/float64(config.YearWindow)))
}

// RoundScore is the full result of scoring one (guess, truth) pair, in exact
// integer units plus the doubled weighted value.
type RoundScore struct {
	DistanceKm float64
	YearDelta  int
	LocPts     int
	YearPts    int
	Base       int // LocPts + YearPts, 0..1000
	K          int // 2, 3 or 4
	RoundT2    int // Base * K
}

// WeightedT2 multiplies a base score by the doubled multiplier k.
func WeightedT2(base, k int) int { return base * k }

// ScoreGuess computes the round score for one guess using the spec radius.
func ScoreGuess(guessLat, guessLng float64, guessYear int, trueLat, trueLng float64, trueYear, k int) RoundScore {
	return ScoreGuessWithRadius(guessLat, guessLng, guessYear, trueLat, trueLng, trueYear, k, config.LocRadiusKm)
}

// ScoreGuessWithRadius computes the round score with a runtime location radius.
func ScoreGuessWithRadius(guessLat, guessLng float64, guessYear int, trueLat, trueLng float64, trueYear, k int, radiusKm float64) RoundScore {
	d := HaversineKm(guessLat, guessLng, trueLat, trueLng)
	dy := guessYear - trueYear
	if dy < 0 {
		dy = -dy
	}
	loc := LocationPointsForRadius(d, radiusKm)
	year := YearPoints(dy)
	base := loc + year
	return RoundScore{
		DistanceKm: d,
		YearDelta:  dy,
		LocPts:     loc,
		YearPts:    year,
		Base:       base,
		K:          k,
		RoundT2:    WeightedT2(base, k),
	}
}

// SessionCTFPts converts a team's doubled session total into CTF points:
// round_half_up(budget * teamT2 / maxPossibleT2), or 0 when nothing is scoreable.
func SessionCTFPts(budget, teamT2, maxPossibleT2 int) int {
	if maxPossibleT2 <= 0 || budget <= 0 || teamT2 <= 0 {
		return 0
	}
	return RoundHalfUp(float64(budget) * float64(teamT2) / float64(maxPossibleT2))
}

// MaxPossibleT2 sums 1000 * k over the non-voided rounds.
func MaxPossibleT2(rounds []RoundWeight) int {
	total := 0
	for _, r := range rounds {
		if r.Voided {
			continue
		}
		total += 1000 * r.K
	}
	return total
}

// RoundWeight is the multiplier configuration for one round.
type RoundWeight struct {
	Round  int
	K      int
	Voided bool
}

// TeamT2 sums round_t2 for the supplied per-round results, skipping voided rounds.
func TeamT2(rounds []RoundWeight, t2ByRound map[int]int) int {
	total := 0
	for _, r := range rounds {
		if r.Voided {
			continue
		}
		total += t2ByRound[r.Round]
	}
	return total
}

// MultiplierFromK converts the exact doubled integer back to the display
// multiplier (2 -> 1.0, 3 -> 1.5, 4 -> 2.0).
func MultiplierFromK(k int) float64 { return float64(k) / 2 }

// KFromMultiplier validates an admin multiplier and returns its doubled integer.
func KFromMultiplier(mult float64) (int, bool) {
	return config.ValidMultiplierK(mult)
}

// FormatDistance implements the UI distance contract:
//   - values that round (half-up, one decimal) below 10 km keep one decimal,
//   - values >= 10 km (including 9.96 which rounds to 10.0) are integers,
//   - the space before "km" is always present.
func FormatDistance(km float64) string {
	if math.IsNaN(km) || km < 0 {
		km = 0
	}
	rounded1 := float64(RoundHalfUp(km*10)) / 10
	if rounded1 >= 10 {
		return strconv.Itoa(RoundHalfUp(km)) + " km"
	}
	s := strconv.FormatFloat(rounded1, 'f', 1, 64)
	return s + " km"
}

// FormatThousands inserts comma thousands separators (8500 -> "8,500").
func FormatThousands(n int) string {
	neg := n < 0
	if neg {
		n = -n
	}
	s := strconv.Itoa(n)
	var out []byte
	for i, c := range []byte(s) {
		if i > 0 && (len(s)-i)%3 == 0 {
			out = append(out, ',')
		}
		out = append(out, c)
	}
	if neg {
		return "-" + string(out)
	}
	return string(out)
}

// FormatSignedPoints renders a CTF delta with an explicit sign when non-zero.
func FormatSignedPoints(delta int) string {
	if delta > 0 {
		return "+" + strconv.Itoa(delta)
	}
	if delta < 0 {
		return strconv.Itoa(delta)
	}
	return "0"
}

// ClampInt clamps v into [lo, hi].
func ClampInt(v, lo, hi int) int {
	if v < lo {
		return lo
	}
	if v > hi {
		return hi
	}
	return v
}

// LeaderboardLess is the canonical ordering: ctf points desc, total game t2
// desc, points_reached_at asc, team_id asc. Rows must already omit DQ teams.
func LeaderboardLess(a, b protocol.LeaderboardRow, aReached, bReached int64) bool {
	if a.CTFPoints != b.CTFPoints {
		return a.CTFPoints > b.CTFPoints
	}
	if a.TotalGameScore != b.TotalGameScore {
		return a.TotalGameScore > b.TotalGameScore
	}
	if aReached != bReached {
		return aReached < bReached
	}
	return a.TeamID < b.TeamID
}

// SortStandings orders session standings by session t2 descending then team id,
// producing a deterministic rank.
func SortStandings(rows []SessionT2Row) []SessionT2Row {
	out := make([]SessionT2Row, len(rows))
	copy(out, rows)
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].T2 != out[j].T2 {
			return out[i].T2 > out[j].T2
		}
		return out[i].TeamID < out[j].TeamID
	})
	for i := range out {
		out[i].Rank = i + 1
	}
	return out
}

// SessionT2Row is a team's raw doubled score inside one session.
type SessionT2Row struct {
	Rank   int
	TeamID string
	Team   string
	T2     int
}

func clamp(v, lo, hi float64) float64 {
	if v < lo {
		return lo
	}
	if v > hi {
		return hi
	}
	return v
}
