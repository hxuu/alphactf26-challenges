import { EARTH_RADIUS_KM } from "../contracts/constants";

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

export function isInsideAlgeria(point: Point): boolean {
  return point.lat >= 18 && point.lat <= 38.5 && point.lng >= -9.5 && point.lng <= 12.5;
}

export function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
