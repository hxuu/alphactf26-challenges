// The 50 supported countries for AlphaGuesser. The API/DB field is still
// named `wilaya`, but it carries the ISO 3166-1 numeric country code.

export type Continent = "europe" | "africa" | "americas" | "asia" | "oceania";

export interface Country {
  /** ISO 3166-1 numeric code, stored in the API `wilaya` field. */
  code: number;
  name: string;
  continent: Continent;
}

export const CONTINENT_LABELS: Record<Continent, string> = {
  europe: "Europe",
  africa: "Africa",
  americas: "Americas",
  asia: "Asia",
  oceania: "Oceania",
};

export const CONTINENT_ORDER: readonly Continent[] = [
  "europe",
  "africa",
  "americas",
  "asia",
  "oceania",
];

export const COUNTRIES: readonly Country[] = [
  // Europe
  { code: 250, name: "France", continent: "europe" },
  { code: 826, name: "United Kingdom", continent: "europe" },
  { code: 380, name: "Italy", continent: "europe" },
  { code: 724, name: "Spain", continent: "europe" },
  { code: 276, name: "Germany", continent: "europe" },
  { code: 528, name: "Netherlands", continent: "europe" },
  { code: 203, name: "Czechia", continent: "europe" },
  { code: 40, name: "Austria", continent: "europe" },
  { code: 620, name: "Portugal", continent: "europe" },
  { code: 56, name: "Belgium", continent: "europe" },
  { code: 208, name: "Denmark", continent: "europe" },
  { code: 752, name: "Sweden", continent: "europe" },
  { code: 578, name: "Norway", continent: "europe" },
  { code: 246, name: "Finland", continent: "europe" },
  { code: 352, name: "Iceland", continent: "europe" },
  { code: 372, name: "Ireland", continent: "europe" },
  { code: 300, name: "Greece", continent: "europe" },
  { code: 792, name: "Turkey", continent: "europe" },

  // Africa
  { code: 818, name: "Egypt", continent: "africa" },
  { code: 504, name: "Morocco", continent: "africa" },
  { code: 788, name: "Tunisia", continent: "africa" },
  { code: 686, name: "Senegal", continent: "africa" },
  { code: 404, name: "Kenya", continent: "africa" },
  { code: 710, name: "South Africa", continent: "africa" },
  { code: 288, name: "Ghana", continent: "africa" },
  { code: 231, name: "Ethiopia", continent: "africa" },
  { code: 566, name: "Nigeria", continent: "africa" },
  { code: 646, name: "Rwanda", continent: "africa" },

  // Americas
  { code: 840, name: "United States", continent: "americas" },
  { code: 124, name: "Canada", continent: "americas" },
  { code: 484, name: "Mexico", continent: "americas" },
  { code: 32, name: "Argentina", continent: "americas" },
  { code: 76, name: "Brazil", continent: "americas" },
  { code: 604, name: "Peru", continent: "americas" },
  { code: 152, name: "Chile", continent: "americas" },
  { code: 170, name: "Colombia", continent: "americas" },
  { code: 192, name: "Cuba", continent: "americas" },
  { code: 858, name: "Uruguay", continent: "americas" },

  // Asia
  { code: 392, name: "Japan", continent: "asia" },
  { code: 410, name: "South Korea", continent: "asia" },
  { code: 156, name: "China", continent: "asia" },
  { code: 344, name: "Hong Kong", continent: "asia" },
  { code: 764, name: "Thailand", continent: "asia" },
  { code: 702, name: "Singapore", continent: "asia" },
  { code: 356, name: "India", continent: "asia" },
  { code: 704, name: "Vietnam", continent: "asia" },
  { code: 784, name: "UAE", continent: "asia" },
  { code: 400, name: "Jordan", continent: "asia" },

  // Oceania
  { code: 36, name: "Australia", continent: "oceania" },
  { code: 554, name: "New Zealand", continent: "oceania" },
];

export const COUNTRY_BY_CODE: ReadonlyMap<number, Country> = new Map(
  COUNTRIES.map((country) => [country.code, country]),
);

export function continentForCountry(code: number): Continent | undefined {
  return COUNTRY_BY_CODE.get(code)?.continent;
}

export function continentName(continent: Continent): string {
  return CONTINENT_LABELS[continent];
}

export function continentLabelForCountry(code: number): string | undefined {
  const continent = continentForCountry(code);
  return continent ? CONTINENT_LABELS[continent] : undefined;
}

export function countriesForContinent(continent: Continent): Country[] {
  return COUNTRIES.filter((country) => country.continent === continent);
}

/** ISO numeric code padded to three digits, e.g. 40 → "040". */
export function countryCodeLabel(code: number): string {
  return String(code).padStart(3, "0");
}

export function countryName(code: number): string {
  return COUNTRY_BY_CODE.get(code)?.name ?? `Country ${countryCodeLabel(code)}`;
}

export function countryLabel(code: number): string {
  const country = COUNTRY_BY_CODE.get(code);
  return country ? `${countryCodeLabel(country.code)} · ${country.name}` : `Country ${countryCodeLabel(code)}`;
}
