import { expect, test } from "@playwright/test";
import { haversineKm } from "../../src/net/geo";

const ALGIERS = { lat: 36.7538, lng: 3.0588 };
const BLIDA = { lat: 36.4703, lng: 2.8277 };
const ORAN = { lat: 35.6971, lng: -0.6308 };
const SIDI_BEL_ABBES = { lat: 35.1878, lng: -0.6306 };
const TIZI_OUZOU = { lat: 36.7118, lng: 4.0435 };

test.describe("Haversine reference vectors (R = 6371.0088, tol 0.2 km)", () => {
  test("same point is 0 km and antipodes never produce NaN", () => {
    expect(haversineKm(ALGIERS, ALGIERS)).toBeCloseTo(0, 6);
    const antipodal = haversineKm({ lat: 0, lng: 0 }, { lat: 0, lng: 180 });
    expect(Number.isFinite(antipodal)).toBe(true);
    expect(antipodal).toBeCloseTo(Math.PI * 6371.0088, 0);
  });

  test("Algiers -> Blida is ~37.7 km", () => {
    expect(haversineKm(ALGIERS, BLIDA)).toBeGreaterThan(37.5);
    expect(haversineKm(ALGIERS, BLIDA)).toBeLessThan(37.9);
  });

  test("Oran -> Sidi Bel Abbès is ~56.4 km", () => {
    expect(haversineKm(ORAN, SIDI_BEL_ABBES)).toBeGreaterThan(56.1);
    expect(haversineKm(ORAN, SIDI_BEL_ABBES)).toBeLessThan(56.8);
  });

  test("Algiers -> Tizi Ouzou is ~88.1 km", () => {
    expect(haversineKm(ALGIERS, TIZI_OUZOU)).toBeGreaterThan(87.6);
    expect(haversineKm(ALGIERS, TIZI_OUZOU)).toBeLessThan(88.5);
  });
});
