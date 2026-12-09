// Package protocol defines the frozen WebSocket wire contract for AlgeriaGuessr v2.0.
// Mirrors 06-realtime-fairness.md and contracts/protocol.ts verbatim.
package protocol

import "encoding/json"

type TeamStatus string

const (
	TeamActive       TeamStatus = "ACTIVE"
	TeamDisqualified TeamStatus = "DISQUALIFIED"
)

type Scope string

const (
	ScopeTeam  Scope = "team"
	ScopeStage Scope = "stage"
	ScopeAdmin Scope = "admin"
)

type Role string

const (
	RolePilot   Role = "pilot"
	RoleWatcher Role = "watcher"
	RoleStage   Role = "stage"
	RoleAdmin   Role = "admin"
)

type SessionState string

const (
	SessionDraft       SessionState = "DRAFT"
	SessionLobby       SessionState = "LOBBY"
	SessionCountdown   SessionState = "COUNTDOWN"
	SessionRoundActive SessionState = "ROUND_ACTIVE"
	SessionPaused      SessionState = "PAUSED"
	SessionRoundReveal SessionState = "ROUND_REVEAL"
	SessionComplete    SessionState = "SESSION_COMPLETE"
	SessionVoided      SessionState = "VOIDED"
)

type SeatStatus string

const (
	SeatOccupied SeatStatus = "occupied"
	SeatVacant   SeatStatus = "vacant"
)

type Envelope struct {
	V    int             `json:"v"`
	Type string          `json:"type"`
	Seq  int64           `json:"seq,omitempty"`
	Ts   int64           `json:"ts"`
	Data json.RawMessage `json:"data"`
}

// --- Shared sub-structures ---

type TeamRef struct {
	ID     string     `json:"id"`
	Name   string     `json:"name"`
	Status TeamStatus `json:"status"`
}

type SessionCard struct {
	ID                string       `json:"id"`
	Title             string       `json:"title"`
	Status            SessionState `json:"status"`
	CTFBudget         int          `json:"ctf_budget"`
	RoundCount        int          `json:"round_count"`
	YourSessionCTFPts *int         `json:"your_session_ctf_pts,omitempty"`
}

type LeaderboardRow struct {
	Rank           int      `json:"rank"`
	TeamID         string   `json:"team_id"`
	Team           string   `json:"team"`
	CTFPoints      int      `json:"ctf_points"`
	TotalGameScore float64  `json:"total_game_score"`
	SessionScore   *float64 `json:"session_score,omitempty"`
	LastRoundDelta *float64 `json:"last_round_delta,omitempty"`
}

type EncryptedImageInfo struct {
	URL       string `json:"url"`
	IV        string `json:"iv"`        // Standard base64, 12 random bytes
	MimeType  string `json:"mime_type"` // e.g. "image/jpeg"
	ExpiresAt int64  `json:"expires_at"`
	Width     int    `json:"width"`
	Height    int    `json:"height"`
}

type DraftGuess struct {
	Lat  *float64 `json:"lat,omitempty"`
	Lng  *float64 `json:"lng,omitempty"`
	Year *int     `json:"year,omitempty"`
}

type SeatInfo struct {
	Status        SeatStatus `json:"status"`
	PilotClientID *string    `json:"pilot_client_id,omitempty"`
	HoldUntil     *int64     `json:"hold_until,omitempty"`
}

type TruthInfo struct {
	Lat       float64 `json:"lat"`
	Lng       float64 `json:"lng"`
	Year      int     `json:"year"`
	PlaceName string  `json:"place_name"`
}

type TeamRoundSubmission struct {
	TeamID        string   `json:"team_id"`
	Team          string   `json:"team"`
	Submitted     bool     `json:"submitted"`
	AutoSubmitted bool     `json:"auto_submitted"`
	Lat           *float64 `json:"lat,omitempty"`
	Lng           *float64 `json:"lng,omitempty"`
	Year          *int     `json:"year,omitempty"`
	DistanceKm    *float64 `json:"distance_km,omitempty"`
	YearDelta     *int     `json:"year_delta,omitempty"`
	LocPts        int      `json:"loc_pts"`
	YearPts       int      `json:"year_pts"`
	WeightedPts   float64  `json:"weighted_pts"`
}

type SessionStanding struct {
	Rank          int     `json:"rank"`
	TeamID        string  `json:"team_id"`
	Team          string  `json:"team"`
	SessionScore  float64 `json:"session_score"`
	SessionCTFPts int     `json:"session_ctf_pts"`
	TotalCTFPts   int     `json:"total_ctf_pts"`
}

type SessionSummaryRound struct {
	Round           int                   `json:"round"`
	Multiplier      float64               `json:"multiplier"`
	Voided          bool                  `json:"voided"`
	Truth           TruthInfo             `json:"truth"`
	SummaryImageURL string                `json:"summary_image_url"`
	Submissions     []TeamRoundSubmission `json:"submissions"`
}

// --- Server -> Client payloads ---

type HelloData struct {
	ServerTime      int64    `json:"server_time"`
	ProtocolVersion int      `json:"protocol_version"`
	Mode            string   `json:"mode"` // "local" | "rctf2"
	ClientID        string   `json:"client_id"`
	Scope           Scope    `json:"scope"`
	Team            *TeamRef `json:"team,omitempty"`
	Role            Role     `json:"role"`
}

type PongData struct {
	ClientSend int64 `json:"client_send"`
	ServerTime int64 `json:"server_time"`
}

type LobbyStateData struct {
	Sessions        []SessionCard `json:"sessions"`
	ActiveSessionID *string       `json:"active_session_id,omitempty"`
	YourCTFPoints   *int          `json:"your_ctf_points,omitempty"`
	YourRank        *int          `json:"your_rank,omitempty"`
}

type LeaderboardData struct {
	Rows []LeaderboardRow `json:"rows"`
}

type SessionCountdownData struct {
	SessionID       string `json:"session_id"`
	Title           string `json:"title"`
	CTFBudget       int    `json:"ctf_budget"`
	TotalRounds     int    `json:"total_rounds"`
	CountdownEndsAt int64  `json:"countdown_ends_at"`
}

type RoundPrepareData struct {
	SessionID   string             `json:"session_id"`
	Round       int                `json:"round"`
	TotalRounds int                `json:"total_rounds"`
	DurationS   int                `json:"duration_s"`
	Multiplier  float64            `json:"multiplier"`
	Image       EncryptedImageInfo `json:"image"`
}

type RoundGoData struct {
	SessionID  string `json:"session_id"`
	Round      int    `json:"round"`
	GoAt       int64  `json:"go_at"`
	DeadlineAt int64  `json:"deadline_at"`
	DecryptKey string `json:"decrypt_key"` // Standard base64, 32 random bytes
}

type RoundExtendedData struct {
	SessionID  string `json:"session_id"`
	Round      int    `json:"round"`
	DeadlineAt int64  `json:"deadline_at"`
	AddedS     int    `json:"added_s"`
}

type SessionPausedData struct {
	SessionID         string `json:"session_id"`
	Paused            bool   `json:"paused"`
	PausedRemainingMs *int64 `json:"paused_remaining_ms,omitempty"`
	DeadlineAt        *int64 `json:"deadline_at,omitempty"`
}

type RoundVoidedData struct {
	SessionID string `json:"session_id"`
	Round     int    `json:"round"`
	Reason    string `json:"reason"`
}

type SubmitAckData struct {
	SessionID  string `json:"session_id"`
	Round      int    `json:"round"`
	RequestID  string `json:"request_id"`
	AcceptedAt int64  `json:"accepted_at"`
}

type SubmissionProgressData struct {
	SessionID        string `json:"session_id"`
	Round            int    `json:"round"`
	SubmittedCount   int    `json:"submitted_count"`
	ActiveTeamsCount int    `json:"active_teams_count"`
}

type PilotStateData struct {
	SessionID string   `json:"session_id"`
	Round     int      `json:"round"`
	Lat       *float64 `json:"lat,omitempty"`
	Lng       *float64 `json:"lng,omitempty"`
	Year      *int     `json:"year,omitempty"`
	Submitted bool     `json:"submitted"`
}

type SeatStateData struct {
	SessionID     string     `json:"session_id"`
	Seat          SeatStatus `json:"seat"`
	PilotClientID *string    `json:"pilot_client_id,omitempty"`
	HoldUntil     *int64     `json:"hold_until,omitempty"`
}

type RoundRevealData struct {
	SessionID    string                `json:"session_id"`
	Round        int                   `json:"round"`
	Multiplier   float64               `json:"multiplier"`
	Truth        TruthInfo             `json:"truth"`
	Submissions  []TeamRoundSubmission `json:"submissions"`
	Leaderboard  []LeaderboardRow      `json:"leaderboard"`
	RevealEndsAt int64                 `json:"reveal_ends_at"`
}

type SessionSnapshotData struct {
	SessionID         string              `json:"session_id"`
	Title             string              `json:"title"`
	State             SessionState        `json:"state"`
	CTFBudget         int                 `json:"ctf_budget"`
	Round             int                 `json:"round"`
	TotalRounds       int                 `json:"total_rounds"`
	Multiplier        float64             `json:"multiplier"`
	Role              Role                `json:"role"`
	CountdownEndsAt   *int64              `json:"countdown_ends_at,omitempty"`
	GoAt              *int64              `json:"go_at,omitempty"`
	DeadlineAt        *int64              `json:"deadline_at,omitempty"`
	PausedRemainingMs *int64              `json:"paused_remaining_ms,omitempty"`
	RevealEndsAt      *int64              `json:"reveal_ends_at,omitempty"`
	Image             *EncryptedImageInfo `json:"image,omitempty"`
	DecryptKey        *string             `json:"decrypt_key,omitempty"` // ONLY in ROUND_ACTIVE or ROUND_REVEAL
	SubmittedCount    int                 `json:"submitted_count"`
	ActiveTeamsCount  int                 `json:"active_teams_count"`
	YouSubmitted      bool                `json:"you_submitted"`
	Draft             *DraftGuess         `json:"draft,omitempty"`
	Seat              *SeatInfo           `json:"seat,omitempty"`
	Reveal            *RoundRevealData    `json:"reveal,omitempty"`
}

type SessionCompleteData struct {
	SessionID        string                `json:"session_id"`
	Title            string                `json:"title"`
	CTFBudget        int                   `json:"ctf_budget"`
	MaxPossibleScore float64               `json:"max_possible_score"`
	Standings        []SessionStanding     `json:"standings"`
	Rounds           []SessionSummaryRound `json:"rounds"`
}

type SessionVoidedData struct {
	SessionID string `json:"session_id"`
	Reason    string `json:"reason"`
}

type ErrorData struct {
	Code      string  `json:"code"`
	Message   string  `json:"message"`
	RequestID *string `json:"request_id,omitempty"`
}

// --- Client -> Server payloads ---

type ClaimPilotReq struct {
	SessionID string `json:"session_id"`
}

type HandOffPilotReq struct {
	SessionID string `json:"session_id"`
}

type ImageReadyReq struct {
	SessionID string `json:"session_id"`
	Round     int    `json:"round"`
}

type PilotUpdateReq struct {
	SessionID string   `json:"session_id"`
	Round     int      `json:"round"`
	Lat       *float64 `json:"lat,omitempty"`
	Lng       *float64 `json:"lng,omitempty"`
	Year      *int     `json:"year,omitempty"`
}

type SubmitReq struct {
	SessionID string  `json:"session_id"`
	Round     int     `json:"round"`
	Lat       float64 `json:"lat"`
	Lng       float64 `json:"lng"`
	Year      int     `json:"year"`
	RequestID string  `json:"request_id"`
	ClientTs  int64   `json:"client_ts"`
}

type PingReq struct {
	ClientSend int64 `json:"client_send"`
}
