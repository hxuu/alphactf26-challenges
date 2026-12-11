import type { AdminFlag, PoolCount, PoolSummary, ReplayEvent } from "./types";
import { CONTINENT_LABELS, COUNTRY_BY_CODE, countryCodeLabel, type Continent } from "../contracts/countries";

export function normalizePool(value: unknown): PoolCount[] {
  if (!value) return [];
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        if (typeof item === "object" && item !== null) {
          const record = item as Record<string, unknown>;
          return { key: String(record.key ?? record.name ?? record.label ?? "?"), count: Number(record.count ?? 0) };
        }
        return null;
      })
      .filter((item): item is PoolCount => item !== null);
  }
  if (typeof value === "object") {
    return Object.entries(value as Record<string, unknown>).map(([key, count]) => ({
      key,
      count: typeof count === "number" ? count : Number(count) || 0,
    }));
  }
  return [];
}

export function normalizePoolSummary(raw: unknown): PoolSummary {
  const record = (raw ?? {}) as Record<string, unknown>;
  return {
    by_status: normalizePool(record.by_status),
    by_wilaya: normalizePool(record.by_wilaya),
    by_region: normalizePool(record.by_region),
    by_era: normalizePool(record.by_era),
    total: Number(record.total ?? 0),
  };
}

export function flagType(flag: AdminFlag): string {
  return flag.flag_type ?? flag.type ?? flag.code ?? "flag";
}

export function flagEvidenceText(flag: AdminFlag): string {
  const evidence = flag.evidence;
  if (typeof evidence === "string") {
    try {
      return JSON.stringify(JSON.parse(evidence), null, 2);
    } catch {
      return evidence;
    }
  }
  if (evidence && typeof evidence === "object") {
    try {
      return JSON.stringify(evidence, null, 2);
    } catch {
      return "Evidence attached";
    }
  }
  return flag.resolved_note ?? flag.note ?? "No evidence payload";
}

export function eventTimestamp(event: ReplayEvent): number {
  if (typeof event.server_ts === "number") return event.server_ts;
  const parsed = Date.parse(event.server_ts);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function replayRound(event: ReplayEvent): number | null {
  const round = event.round ?? event.round_num;
  return typeof round === "number" ? round : null;
}

export function replayGuess(event: ReplayEvent): { lat?: number; lng?: number; year?: number } {
  const payload = (event.payload ?? {}) as Record<string, unknown>;
  const lat = Number(payload.lat);
  const lng = Number(payload.lng);
  const year = Number(payload.year);
  return {
    lat: Number.isFinite(lat) ? lat : undefined,
    lng: Number.isFinite(lng) ? lng : undefined,
    year: Number.isFinite(year) ? year : undefined,
  };
}

export function eraLabel(key: string): string {
  return key.replace(/_/g, " ");
}

export function countryLabel(key: string): string {
  const code = Number(key);
  if (!Number.isFinite(code)) return key;
  const country = COUNTRY_BY_CODE.get(code);
  return country ? `${countryCodeLabel(code)} · ${country.name}` : `Country ${countryCodeLabel(code)}`;
}

export function continentLabel(key: string): string {
  const normalized = key.toLowerCase().replace(/[\s-]+/g, "_") as Continent;
  return CONTINENT_LABELS[normalized] ?? key.replace(/_/g, " ");
}
