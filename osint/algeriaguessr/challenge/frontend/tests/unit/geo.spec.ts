import { expect, test } from "@playwright/test";
import { haversineKm } from "../../src/net/geo";

const PARIS = { lat: 48.8566, lng: 2.3522 };
const LONDON = { lat: 51.5074, lng: -0.1278 };
const NEW_YORK = { lat: 40.7128, lng: -74.006 };
const LOS_ANGELES = { lat: 34.0522, lng: -118.2437 };
const SYDNEY = { lat: -33.8688, lng: 151.2093 };
const MELBOURNE = { lat: -37.8136, lng: 144.9631 };
const TOKYO = { lat: 35.6762, lng: 139.6503 };
const OSAKA = { lat: 34.6937, lng: 135.5023 };

test.describe("Haversine reference vectors (R = 6371.0088, tol 0.2 km)", () => {
  test("same point is 0 km and antipodes never produce NaN", () => {
    expect(haversineKm(PARIS, PARIS)).toBeCloseTo(0, 6);
    const antipodal = haversineKm({ lat: 0, lng: 0 }, { lat: 0, lng: 180 });
    expect(Number.isFinite(antipodal)).toBe(true);
    expect(antipodal).toBeCloseTo(Math.PI * 6371.0088, 0);
  });

  test("Paris -> London is ~343.6 km", () => {
    expect(haversineKm(PARIS, LONDON)).toBeGreaterThan(343.4);
    expect(haversineKm(PARIS, LONDON)).toBeLessThan(343.8);
  });

  test("New York -> Los Angeles is ~3935.8 km", () => {
    expect(haversineKm(NEW_YORK, LOS_ANGELES)).toBeGreaterThan(3935.5);
    expect(haversineKm(NEW_YORK, LOS_ANGELES)).toBeLessThan(3936.0);
  });

  test("Sydney -> Melbourne is ~713.4 km", () => {
    expect(haversineKm(SYDNEY, MELBOURNE)).toBeGreaterThan(713.2);
    expect(haversineKm(SYDNEY, MELBOURNE)).toBeLessThan(713.7);
  });

  test("Tokyo -> Osaka is ~392.4 km", () => {
    expect(haversineKm(TOKYO, OSAKA)).toBeGreaterThan(392.2);
    expect(haversineKm(TOKYO, OSAKA)).toBeLessThan(392.7);
  });
});
