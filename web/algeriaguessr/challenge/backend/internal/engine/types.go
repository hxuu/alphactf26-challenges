// Package engine implements the authoritative serial session actor, the
// monotonic-clock state machine, pilot seat sub-machine and the encrypted round
// preload barrier.
package engine

import (
	"time"

	"algeriaguessr/internal/protocol"
)

// SocketRef identifies one authenticated WebSocket for per-socket signed URLs.
type SocketRef struct {
	ID       string
	Scope    protocol.Scope
	TeamID   string
	ClientID string
}

// Audience is the realtime hub seen from the session actor. The engine never
// imports the realtime package; it only depends on this interface.
type Audience interface {
	// Sockets returns every authenticated socket currently attached.
	Sockets() []SocketRef
	// Send writes one frame to a specific socket.
	Send(socketID, msgType string, data any)
	// SendClient writes to every socket with that per-tab client_id.
	SendClient(clientID, msgType string, data any)
	// SendTeam writes to every tab of a team, except the given client id.
	SendTeam(teamID, exceptClientID, msgType string, data any)
	// Broadcast writes to every authenticated socket.
	Broadcast(msgType string, data any)
	// IsClientConnected reports whether that tab currently has a socket.
	IsClientConnected(clientID string) bool
	// ConnectedTeams returns team ids with at least one connected tab.
	ConnectedTeams() map[string]bool
	// TeamTabs returns the client ids currently connected for a team.
	TeamTabs(teamID string) []string
}

// Viewer describes who is asking for a snapshot.
type Viewer struct {
	SocketID string
	Scope    protocol.Scope
	TeamID   string
	ClientID string
}

// ClientCommand is one player WebSocket command forwarded by the hub.
type ClientCommand struct {
	SessionID string
	SocketID  string
	ClientID  string
	TeamID    string
	Scope     protocol.Scope
	Type      string
	Payload   []byte
}

// SessionBrief is the admin-facing session summary embedded in dashboards.
type SessionBrief struct {
	ID           string                `json:"id"`
	Title        string                `json:"title"`
	State        protocol.SessionState `json:"state"`
	CTFBudget    int                   `json:"ctf_budget"`
	CurrentRound int                   `json:"current_round"`
	Rounds       []SessionRoundBrief   `json:"rounds"`
}

// SessionRoundBrief is one configured round in the admin shape.
type SessionRoundBrief struct {
	Round      int         `json:"round"`
	ImageID    string      `json:"image_id"`
	DurationS  int         `json:"duration_s"`
	Multiplier float64     `json:"multiplier"`
	Voided     bool        `json:"voided"`
	VoidReason string      `json:"void_reason,omitempty"`
	Image      *ImageBrief `json:"image,omitempty"`
}

// ImageBrief is the READY image summary used by the builder.
type ImageBrief struct {
	ID         string `json:"id"`
	Author     string `json:"author"`
	PlaceName  string `json:"place_name"`
	Wilaya     int    `json:"wilaya"`
	Region     string `json:"region"`
	Difficulty string `json:"difficulty"`
	TrueYear   int    `json:"true_year"`
}

// LiveDashboard is GET /api/admin/live.
type LiveDashboard struct {
	Session           SessionBrief `json:"session"`
	Round             int          `json:"round"`
	State             string       `json:"state"`
	DeadlineAt        *int64       `json:"deadline_at,omitempty"`
	PausedRemainingMs *int64       `json:"paused_remaining_ms,omitempty"`
	Counts            LiveCounts   `json:"counts"`
	Teams             []LiveTeam   `json:"teams"`
}

type LiveCounts struct {
	Submitted int `json:"submitted"`
	Active    int `json:"active"`
}

type LiveTeam struct {
	TeamID        string   `json:"team_id"`
	Team          string   `json:"team"`
	Status        string   `json:"status"`
	Connected     bool     `json:"connected"`
	Seat          string   `json:"seat"`
	HasDraft      bool     `json:"has_draft"`
	Submitted     bool     `json:"submitted"`
	AutoSubmitted bool     `json:"auto_submitted"`
	Lat           *float64 `json:"lat,omitempty"`
	Lng           *float64 `json:"lng,omitempty"`
	Year          *int     `json:"year,omitempty"`
	DistanceKm    *float64 `json:"distance_km,omitempty"`
	YearDelta     *int     `json:"year_delta,omitempty"`
}

// Clock is the monotonic time source. Deadlines never come from client time.
type Clock interface {
	Now() time.Time
	AfterFunc(d time.Duration, f func()) Timer
}

// Timer is a cancellable AfterFunc handle.
type Timer interface {
	Stop() bool
}

type realClock struct{}

func (realClock) Now() time.Time { return time.Now() }
func (realClock) AfterFunc(d time.Duration, f func()) Timer {
	return realTimer{t: time.AfterFunc(d, f)}
}

type realTimer struct{ t *time.Timer }

func (r realTimer) Stop() bool { return r.t.Stop() }

// NewRealClock is the production clock.
func NewRealClock() Clock { return realClock{} }
