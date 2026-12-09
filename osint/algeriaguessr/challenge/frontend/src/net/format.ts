// Number + time formatting shared by every surface. Mirrors the UI contract in
// spec/01-game-rules.md §6 and the vectors in spec/test-vectors.json.

export function roundHalfUp(x: number): number {
  return Math.floor(x + 0.5);
}

/**
 * Distances under 10 km show one decimal (round half up); distances that round
 * to 10.0 km or more show integers. Values under 10 km are padded to 4 digits.
 */
export function formatDistance(km: number): string {
  if (!Number.isFinite(km)) return "—";
  const oneDecimal = roundHalfUp(km * 10) / 10;
  if (oneDecimal >= 10) return `${Math.round(km).toLocaleString("en-US")} km`;
  return `${oneDecimal.toFixed(1)} km`;
}

export function formatYear(year: number): string {
  if (!Number.isFinite(year)) return "—";
  return String(Math.trunc(year)).padStart(4, "0");
}

export function formatPoints(points: number): string {
  if (!Number.isFinite(points)) return "—";
  return Math.round(points).toLocaleString("en-US");
}

/** Signed CTF delta: +116, -10, 0. */
export function formatSignedDelta(delta: number): string {
  const n = Math.round(delta);
  if (n > 0) return `+${n.toLocaleString("en-US")}`;
  if (n < 0) return `-${Math.abs(n).toLocaleString("en-US")}`;
  return "0";
}

/** Signed score delta with a tabular glyph, used in reveal leaderboards. */
export function formatScoreDelta(delta: number): string {
  return formatSignedDelta(delta);
}

/** mm:ss for a duration in milliseconds (rounds up so 0.4 s still shows 0:01). */
export function formatTimer(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function formatClock(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function formatMultiplier(multiplier: number): string {
  const rounded = Math.round(multiplier * 10) / 10;
  return Number.isInteger(rounded) ? `x${rounded}` : `x${rounded.toFixed(1)}`;
}

/** x1.5 gets a neutral chip; x2 gets the gold fill. */
export function isGoldMultiplier(multiplier: number): boolean {
  return multiplier >= 1.99;
}

export function formatDateTime(iso: string | number | undefined): string {
  if (iso === undefined || iso === null || iso === "") return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatDate(iso: string | number | undefined): string {
  if (iso === undefined || iso === null || iso === "") return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
}

export function formatScoreT2(t2: number): string {
  const points = t2 / 2;
  return Number.isInteger(points) ? formatPoints(points) : points.toFixed(1);
}

export function pluralize(n: number, singular: string, plural = `${singular}s`): string {
  return `${n} ${n === 1 ? singular : plural}`;
}
