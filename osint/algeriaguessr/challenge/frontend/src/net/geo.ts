import { EARTH_RADIUS_KM } from "../contracts/constants";
import { WORLD_BOUNDS } from "../contracts/geo";

export interface Point {
  lat: number;
  lng: number;
}

const toRad = (degrees: number) => (degrees * Math.PI) / 180;

/** Haversine distance in km, identical to the server formula. */
export function haversineKm(a: Point, b: Point): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(Math.min(1, Math.max(0, h))));
}

export function isInsideWorld(point: Point): boolean {
  return (
    Number.isFinite(point.lat) &&
    Number.isFinite(point.lng) &&
    point.lat >= WORLD_BOUNDS[0][1] &&
    point.lat <= WORLD_BOUNDS[1][1] &&
    point.lng >= WORLD_BOUNDS[0][0] &&
    point.lng <= WORLD_BOUNDS[1][0]
  );
}

export function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
