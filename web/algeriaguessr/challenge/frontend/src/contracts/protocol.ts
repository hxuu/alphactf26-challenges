// Frozen WebSocket wire contract for AlgeriaGuessr v2.0.
// Mirrors 06-realtime-fairness.md and contracts/protocol.go verbatim.

export type TeamStatus = "ACTIVE" | "DISQUALIFIED";
export type Scope = "team" | "stage" | "admin";
export type Role = "pilot" | "watcher" | "stage" | "admin";
export type SessionState =
  | "DRAFT"
  | "LOBBY"
  | "COUNTDOWN"
  | "ROUND_ACTIVE"
  | "PAUSED"
  | "ROUND_REVEAL"
  | "SESSION_COMPLETE"
  | "VOIDED";
export type SeatStatus = "occupied" | "vacant";

export interface Envelope<TType extends string = string, TData = unknown> {
  v: 2;
  type: TType;
  seq?: number;
  ts: number;
  data: TData;
}

export interface TeamRef {
  id: string;
  name: string;
  status: TeamStatus;
}

export interface SessionCard {
  id: string;
  title: string;
  status: SessionState;
  ctf_budget: number;
  round_count: number;
  your_session_ctf_pts?: number;
}

export interface LeaderboardRow {
  rank: number;
  team_id: string;
  team: string;
  ctf_points: number;
  total_game_score: number;
  session_score?: number;
  last_round_delta?: number;
}

export interface EncryptedImageInfo {
  url: string;
  iv: string; // Standard base64, 12 random bytes
  mime_type: string;
  expires_at: number;
  width: number;
  height: number;
}

export interface DraftGuess {
  lat?: number;
  lng?: number;
  year?: number;
}

export interface SeatInfo {
  status: SeatStatus;
  pilot_client_id?: string;
  hold_until?: number;
}

export interface TruthInfo {
  lat: number;
  lng: number;
  year: number;
  place_name: string;
}

export interface TeamRoundSubmission {
  team_id: string;
  team: string;
  submitted: boolean;
  auto_submitted: boolean;
  lat?: number;
  lng?: number;
  year?: number;
  distance_km?: number;
  year_delta?: number;
  loc_pts: number;
  year_pts: number;
  weighted_pts: number;
}

export interface SessionStanding {
  rank: number;
  team_id: string;
  team: string;
  session_score: number;
  session_ctf_pts: number;
  total_ctf_pts: number;
}

export interface SessionSummaryRound {
  round: number;
  multiplier: number;
  voided: boolean;
  truth: TruthInfo;
  summary_image_url: string;
  submissions: TeamRoundSubmission[];
}

// --- Server -> Client payloads ---

export interface HelloData {
  server_time: number;
  protocol_version: number;
  mode: "local" | "rctf2";
  client_id: string;
  scope: Scope;
  team?: TeamRef;
  role: Role;
}

export interface PongData {
  client_send: number;
  server_time: number;
}

export interface LobbyStateData {
  sessions: SessionCard[];
  active_session_id?: string;
  your_ctf_points?: number;
  your_rank?: number;
}

export interface LeaderboardData {
  rows: LeaderboardRow[];
}

export interface SessionCountdownData {
  session_id: string;
  title: string;
  ctf_budget: number;
  total_rounds: number;
  countdown_ends_at: number;
}

export interface RoundPrepareData {
  session_id: string;
  round: number;
  total_rounds: number;
  duration_s: number;
  multiplier: number;
  image: EncryptedImageInfo;
}

export interface RoundGoData {
  session_id: string;
  round: number;
  go_at: number;
  deadline_at: number;
  decrypt_key: string; // Standard base64, 32 random bytes
}

export interface RoundExtendedData {
  session_id: string;
  round: number;
  deadline_at: number;
  added_s: number;
}

export interface SessionPausedData {
  session_id: string;
  paused: boolean;
  paused_remaining_ms?: number;
  deadline_at?: number;
}

export interface RoundVoidedData {
  session_id: string;
  round: number;
  reason: string;
}

export interface SubmitAckData {
  session_id: string;
  round: number;
  request_id: string;
  accepted_at: number;
}

export interface SubmissionProgressData {
  session_id: string;
  round: number;
  submitted_count: number;
  active_teams_count: number;
}

export interface PilotStateData {
  session_id: string;
  round: number;
  lat?: number;
  lng?: number;
  year?: number;
  submitted: boolean;
}

export interface SeatStateData {
  session_id: string;
  seat: SeatStatus;
  pilot_client_id?: string;
  hold_until?: number;
}

export interface RoundRevealData {
  session_id: string;
  round: number;
  multiplier: number;
  truth: TruthInfo;
  submissions: TeamRoundSubmission[];
  leaderboard: LeaderboardRow[];
  reveal_ends_at: number;
}

export interface SessionSnapshotData {
  session_id: string;
  title: string;
  state: SessionState;
  ctf_budget: number;
  round: number;
  total_rounds: number;
  multiplier: number;
  role: Role;
  countdown_ends_at?: number;
  go_at?: number;
  deadline_at?: number;
  paused_remaining_ms?: number;
  reveal_ends_at?: number;
  image?: EncryptedImageInfo;
  decrypt_key?: string; // Present ONLY in ROUND_ACTIVE or ROUND_REVEAL
  submitted_count: number;
  active_teams_count: number;
  you_submitted: boolean;
  draft?: DraftGuess;
  seat?: SeatInfo;
  reveal?: RoundRevealData;
}

export interface SessionCompleteData {
  session_id: string;
  title: string;
  ctf_budget: number;
  max_possible_score: number;
  standings: SessionStanding[];
  rounds: SessionSummaryRound[];
}

export interface SessionVoidedData {
  session_id: string;
  reason: string;
}

export interface ErrorData {
  code: string;
  message: string;
  request_id?: string;
}

export type ServerMessage =
  | Envelope<"hello", HelloData>
  | Envelope<"pong", PongData>
  | Envelope<"lobby_state", LobbyStateData>
  | Envelope<"leaderboard", LeaderboardData>
  | Envelope<"session_snapshot", SessionSnapshotData>
  | Envelope<"session_countdown", SessionCountdownData>
  | Envelope<"round_prepare", RoundPrepareData>
  | Envelope<"round_go", RoundGoData>
  | Envelope<"round_extended", RoundExtendedData>
  | Envelope<"session_paused", SessionPausedData>
  | Envelope<"round_voided", RoundVoidedData>
  | Envelope<"submit_ack", SubmitAckData>
  | Envelope<"submission_progress", SubmissionProgressData>
  | Envelope<"pilot_state", PilotStateData>
  | Envelope<"seat_state", SeatStateData>
  | Envelope<"round_reveal", RoundRevealData>
  | Envelope<"session_complete", SessionCompleteData>
  | Envelope<"session_voided", SessionVoidedData>
  | Envelope<"error", ErrorData>;

// --- Client -> Server payloads ---

export type ClientMessage =
  | Envelope<"claim_pilot", { session_id: string }>
  | Envelope<"hand_off_pilot", { session_id: string }>
  | Envelope<"image_ready", { session_id: string; round: number }>
  | Envelope<
      "pilot_update",
      { session_id: string; round: number; lat?: number; lng?: number; year?: number }
    >
  | Envelope<
      "submit",
      {
        session_id: string;
        round: number;
        lat: number;
        lng: number;
        year: number;
        request_id: string;
        client_ts: number;
      }
    >
  | Envelope<"ping", { client_send: number }>;
