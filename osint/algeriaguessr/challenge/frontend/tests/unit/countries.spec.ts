import { expect, test } from "@playwright/test";
import {
  CONTINENT_LABELS,
  CONTINENT_ORDER,
  COUNTRIES,
  COUNTRY_BY_CODE,
  continentForCountry,
  countryLabel,
  countryName,
} from "../../src/contracts/countries";

test.describe("world country model", () => {
  test("holds 50 unique ISO numeric codes across the five continents", () => {
    expect(COUNTRIES).toHaveLength(50);
    expect(COUNTRY_BY_CODE.size).toBe(50);
    expect(new Set(COUNTRIES.map((country) => country.code)).size).toBe(50);

    const counts = Object.fromEntries(CONTINENT_ORDER.map((continent) => [continent, 0])) as Record<string, number>;
    for (const country of COUNTRIES) {
      expect(CONTINENT_ORDER).toContain(country.continent);
      expect(country.name.length).toBeGreaterThan(1);
      counts[country.continent] += 1;
    }
    expect(counts).toEqual({ europe: 18, africa: 10, americas: 10, asia: 10, oceania: 2 });
  });

  test("resolves names and continents from the API's numeric code", () => {
    expect(continentForCountry(250)).toBe("europe");
    expect(countryName(250)).toBe("France");
    expect(countryLabel(40)).toBe("040 · Austria");
    expect(continentForCountry(400)).toBe("asia");
    expect(countryName(400)).toBe("Jordan");
    expect(continentForCountry(36)).toBe("oceania");
    expect(continentForCountry(999)).toBeUndefined();
    expect(countryName(999)).toBe("Country 999");
    expect(CONTINENT_LABELS.europe).toBe("Europe");
  });
});
