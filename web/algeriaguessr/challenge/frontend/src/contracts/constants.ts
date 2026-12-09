// Single source of truth for frontend AlgeriaGuessr v2.0 constants.
// Mirrors 00-overview.md and contracts/constants.go verbatim.

export const SPEC_VERSION = "2.0" as const;
export const PROTOCOL_VERSION = 2 as const;

// Session & Round Timing
export const TEAM_COUNT = 16 as const;
export const TEAM_SIZE = 5 as const;
export const DEFAULT_SESSION_COUNT = 3 as const;
export const DEFAULT_ROUND_DURATION_S = 90 as const;
export const ROUND_DURATION_MIN_S = 30 as const;
export const ROUND_DURATION_MAX_S = 300 as const;
export const SESSION_COUNTDOWN_SECONDS = 10 as const;
export const REVEAL_SECONDS = 10 as const;
export const IMAGE_READY_BARRIER_MAX_MS = 3000 as const;
export const EARLY_CLOSE_BUFFER_MS = 2000 as const;
export const SUBMIT_GRACE_MS = 750 as const;
export const PILOT_HOLD_SECONDS = 15 as const;

// Scoring & CTF Points
export const LOC_MAX_POINTS = 700 as const;
export const LOC_RADIUS_KM = 150 as const;
export const YEAR_MAX_POINTS = 300 as const;
export const YEAR_WINDOW = 20 as const;
export const YEAR_MIN = 1830 as const;
export const YEAR_MAX = 2026 as const;
export const YEAR_MIDPOINT = Math.floor((YEAR_MIN + YEAR_MAX) / 2); // 1928
export const EARTH_RADIUS_KM = 6371.0088 as const;
export const TEAM_SCORE_CAP = 500 as const;
export const TEAM_SCORE_START = 0 as const;
export const ALLOWED_MULTIPLIERS = [1.0, 1.5, 2.0] as const;

// Realtime & Logging
export const CLOCK_SYNC_SAMPLES = 5 as const;
export const PILOT_UPDATE_MAX_HZ = 10 as const;
export const PILOT_LOG_MAX_HZ = 2 as const;
export const WS_HEARTBEAT_INTERVAL_S = 5 as const;
export const WS_DEAD_PEER_TIMEOUT_S = 10 as const;

// Images, Contribution Rules & Anti-Cheat
export const ZOOM_MAX = 4 as const;
export const IMAGE_LONG_EDGE_PX = 1920 as const;
export const IMAGE_MIN_RAW_EDGE_PX = 1200 as const;
export const IMAGE_WARN_RAW_EDGE_PX = 1920 as const;
export const IMAGE_MAX_UPLOAD_MB = 25 as const;
export const IMAGE_MAX_SERVED_KB = 600 as const;
export const CAMERA_ACCURACY_M = 250 as const;
export const EVIDENCE_MIN_CHARS = 15 as const;
export const IMAGE_URL_BUFFER_SECONDS = 30 as const;
export const SUMMARY_IMAGE_TTL_SECONDS = 600 as const;

// UI Layout & Algeria Map Bounds
export const MIN_VIEWPORT_WIDTH_PX = 1280 as const;
export const MAX_INITIAL_JS_GZIP_KB = 350 as const;
export const ALGERIA_BOUNDS: [[number, number], [number, number]] = [
  [-9.5, 18.0],
  [12.5, 38.5],
];
