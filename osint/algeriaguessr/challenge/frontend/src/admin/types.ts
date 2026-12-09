import type { SessionState } from "../contracts/protocol";
import type { Difficulty, ImageStatus, SourceType } from "../contribute/types";

export interface AdminExif {
  present?: boolean;
  gps_present?: boolean;
  gps?: { lat: number; lng: number };
  lat?: number | null;
  lng?: number | null;
  gps_lat?: number | null;
  gps_lng?: number | null;
  latitude?: number | null;
  longitude?: number | null;
  year?: number | null;
  date_taken?: string | null;
  datetime_original?: string | null;
  make?: string | null;
  model?: string | null;
  [key: string]: unknown;
}

export interface AdminAutoFlag {
  code: string;
  detail?: string;
  image_id?: string;
  match_image_id?: string;
  [key: string]: unknown;
}

export interface AdminImageFiles {
  raw?: string;
  thumb?: string;
  served?: string;
}

export interface AdminImage {
  id: string;
  author: string;
  place_name: string;
  wilaya: number;
  region: string;
  source_type: SourceType;
  difficulty: Difficulty;
  status: ImageStatus;
  auto_flags: AdminAutoFlag[];
  reviewer_notes: string;
  created_at: string;
  width: number;
  height: number;
  true_lat?: number;
  true_lng?: number;
  true_year?: number;
  exif?: AdminExif | null;
  perceptual_hash?: string | null;
  evidence_notes?: string;
  source_url?: string;
  verified_by?: string | null;
  verified_at?: string | null;
  reviewer_is_author?: boolean;
  files?: AdminImageFiles;
  near_duplicates?: Array<{ image_id: string; distance?: number; detail?: string }>;
  [key: string]: unknown;
}

export interface PoolCount {
  key: string;
  count: number;
}

export interface PoolSummary {
  by_status: PoolCount[];
  by_wilaya: PoolCount[];
  by_region: PoolCount[];
  by_era: PoolCount[];
  total: number;
}

export interface AdminRoundImage {
  id?: string;
  place_name?: string;
  wilaya?: number;
  difficulty?: string;
  true_lat?: number;
  true_lng?: number;
  true_year?: number;
  files?: AdminImageFiles;
  [key: string]: unknown;
}

export interface AdminRound {
  round: number;
  image_id: string;
  duration_s: number;
  multiplier: number;
  voided: boolean;
  image?: AdminRoundImage;
}

export interface AdminSession {
  id: string;
  title: string;
  state: SessionState;
  ctf_budget: number;
  current_round: number;
  created_at: string;
  rounds: AdminRound[];
}

export interface LiveTeam {
  team_id: string;
  team: string;
  status: "ACTIVE" | "DISQUALIFIED";
  connected: boolean;
  seat: "occupied" | "vacant";
  has_draft: boolean;
  submitted: boolean;
  auto_submitted: boolean;
  lat?: number;
  lng?: number;
  year?: number;
  distance_km?: number;
  year_delta?: number;
}

export interface LiveState {
  session: AdminSession;
  round: number;
  state: SessionState;
  deadline_at?: number | null;
  paused_remaining_ms?: number | null;
  counts: { submitted: number; active: number };
  teams: LiveTeam[];
}

export interface AdminFlag {
  id: string | number;
  team_id?: string;
  team?: string;
  session_id?: string;
  round?: number;
  type?: string;
  code?: string;
  flag_type?: string;
  status?: string;
  note?: string;
  resolved_note?: string;
  severity?: string;
  evidence?: unknown;
  created_at?: string;
  [key: string]: unknown;
}

export interface ReplayEvent {
  id: number | string;
  session_id?: string;
  round_num?: number;
  round?: number;
  team_id?: string;
  client_id?: string;
  seq: number;
  type: string;
  payload?: unknown;
  server_ts: number | string;
  client_ts?: number;
  [key: string]: unknown;
}

export function exifGps(image: AdminImage): { lat: number; lng: number } | null {
  const exif = image.exif;
  if (!exif) return null;
  if (exif.gps && Number.isFinite(exif.gps.lat) && Number.isFinite(exif.gps.lng)) {
    return { lat: Number(exif.gps.lat), lng: Number(exif.gps.lng) };
  }
  const lat = exif.gps_lat ?? exif.latitude ?? exif.lat;
  const lng = exif.gps_lng ?? exif.longitude ?? exif.lng;
  if (typeof lat === "number" && typeof lng === "number" && Number.isFinite(lat) && Number.isFinite(lng)) {
    return { lat, lng };
  }
  return null;
}

/** The workbench API persists the EXIF year (not a timestamp). */
export function exifYear(image: AdminImage): number | null {
  const year = image.exif?.year;
  return typeof year === "number" && Number.isFinite(year) ? year : null;
}

export function exifDate(image: AdminImage): string | null {
  const exif = image.exif;
  if (!exif) return null;
  const value = exif.date_taken ?? exif.datetime_original;
  return typeof value === "string" && value ? value : null;
}

export async function fetchAdminImage(id: string): Promise<AdminImage> {
  const response = await fetch(`/api/admin/images/${id}`, { credentials: "include", cache: "no-store" });
  const text = await response.text();
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }
  if (!response.ok) {
    const record = (body ?? {}) as { message?: string };
    throw new Error(record.message ?? `Could not load image (${response.status})`);
  }
  if (body && typeof body === "object" && "image" in body) {
    return (body as { image: AdminImage }).image;
  }
  return body as AdminImage;
}

export function adminFileUrl(image: AdminImage, kind: "raw" | "thumb" | "served"): string {
  const fromFiles = image.files?.[kind];
  if (typeof fromFiles === "string" && fromFiles) {
    return new URL(fromFiles, window.location.origin).toString();
  }
  return new URL(`/api/admin/images/${image.id}/file?kind=${kind}`, window.location.origin).toString();
}
