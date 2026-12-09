// Package config holds the single source of truth for all AlgeriaGuessr v2.0 constants.
// Generated from 00-overview.md — do not diverge from the spec.
package config

import "time"

const (
	SpecVersion     = "2.0"
	ProtocolVersion = 2

	// Session & Round Timing
	TeamCount               = 16
	TeamSize                = 5
	DefaultSessionCount     = 3
	DefaultRoundDurationS   = 90
	RoundDurationMinS       = 30
	RoundDurationMaxS       = 300
	SessionCountdownSeconds = 10
	RevealSeconds           = 10
	ImageReadyBarrierMaxMs  = 3000
	EarlyCloseBufferMs      = 2000
	SubmitGraceMs           = 750
	PilotHoldSeconds        = 15

	// Scoring & CTF Points
	LocMaxPoints   = 700
	LocRadiusKm    = 150.0
	YearMaxPoints  = 300
	YearWindow     = 20
	YearMin        = 1830
	YearMax        = 2026
	EarthRadiusKm  = 6371.0088
	TeamScoreCap   = 500
	TeamScoreStart = 0

	// Realtime & Logging
	ClockSyncSamples     = 5
	PilotUpdateMaxHz     = 10
	PilotLogMaxHz        = 2
	WSHeartbeatIntervalS = 5
	WSDeadPeerTimeoutS   = 10

	// Images, Contribution Rules & Anti-Cheat
	ZoomMax                = 4
	ImageLongEdgePx        = 1920
	ImageMinRawEdgePx      = 1200
	ImageWarnRawEdgePx     = 1920
	ImageMaxUploadMB       = 25
	ImageMaxServedKB       = 600
	CameraAccuracyM        = 250
	EvidenceMinChars       = 15
	ImageURLBufferSeconds  = 30
	SummaryImageTTLSeconds = 600
	ClusterFlagMaxDistKm   = 5.0
	ClusterFlagMinErrKm    = 30.0
	FastSubmitFlagS        = 5
	FastSubmitFlagMaxKm    = 15.0
	ScoreboardFailAlertMin = 2
	LatencyP95AlertMs      = 400

	// Algeria Bounds
	AlgeriaLatMin = 18.0
	AlgeriaLatMax = 38.5
	AlgeriaLngMin = -9.5
	AlgeriaLngMax = 12.5
)

const (
	SessionCountdownDuration = SessionCountdownSeconds * time.Second
	RevealDuration           = RevealSeconds * time.Second
	ImageReadyBarrierMax     = ImageReadyBarrierMaxMs * time.Millisecond
	EarlyCloseBuffer         = EarlyCloseBufferMs * time.Millisecond
	SubmitGrace              = SubmitGraceMs * time.Millisecond
	PilotHoldDuration        = PilotHoldSeconds * time.Second
	WSHeartbeatInterval      = WSHeartbeatIntervalS * time.Second
	WSDeadPeerTimeout        = WSDeadPeerTimeoutS * time.Second
)

// ValidMultiplierK maps allowed multipliers (1.0, 1.5, 2.0) to exact doubled integer k (2, 3, 4).
func ValidMultiplierK(mult float64) (int, bool) {
	switch mult {
	case 1.0:
		return 2, true
	case 1.5:
		return 3, true
	case 2.0:
		return 4, true
	default:
		return 0, false
	}
}
