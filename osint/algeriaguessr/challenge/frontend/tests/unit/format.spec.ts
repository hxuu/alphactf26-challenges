import { expect, test } from "@playwright/test";
import {
  formatDistance,
  formatPoints,
  formatScoreT2,
  formatSignedDelta,
  formatTimer,
  formatMultiplier,
  formatYear,
} from "../../src/net/format";

test.describe("UI number formatting contract (spec/01 §6 + test-vectors.json)", () => {
  test("distance vectors", () => {
    const vectors: Array<[number, string]> = [
      [0.0, "0.0 km"],
      [2.34, "2.3 km"],
      [9.94, "9.9 km"],
      [9.96, "10 km"],
      [10.0, "10 km"],
      [12.3, "12 km"],
      [143.4, "143 km"],
      [37.7, "38 km"],
    ];
    for (const [value, expected] of vectors) {
      expect(formatDistance(value), `${value} km`).toBe(expected);
    }
  });

  test("round half up boundaries never leak binary float artefacts", () => {
    expect(formatDistance(1.25)).toBe("1.3 km");
    expect(formatDistance(9.949)).toBe("9.9 km");
    expect(formatDistance(9.951)).toBe("10 km");
  });

  test("years are four digits", () => {
    expect(formatYear(1964)).toBe("1964");
    expect(formatYear(62)).toBe("0062");
    expect(formatYear(1830)).toBe("1830");
  });

  test("CTF deltas show an explicit sign", () => {
    expect(formatSignedDelta(116)).toBe("+116");
    expect(formatSignedDelta(-10)).toBe("-10");
    expect(formatSignedDelta(0)).toBe("0");
  });

  test("thousands separator is a comma and t2 decimals only show .5", () => {
    expect(formatPoints(8500)).toBe("8,500");
    expect(formatPoints(116)).toBe("116");
    expect(formatScoreT2(3)).toBe("1.5");
    expect(formatScoreT2(4)).toBe("2");
  });

  test("timer is mm:ss and rounds up partial seconds", () => {
    expect(formatTimer(90_000)).toBe("1:30");
    expect(formatTimer(750)).toBe("0:01");
    expect(formatTimer(0)).toBe("0:00");
    expect(formatTimer(-5)).toBe("0:00");
  });

  test("multipliers render x1, x1.5, x2", () => {
    expect(formatMultiplier(1)).toBe("x1");
    expect(formatMultiplier(1.5)).toBe("x1.5");
    expect(formatMultiplier(2)).toBe("x2");
  });
});
