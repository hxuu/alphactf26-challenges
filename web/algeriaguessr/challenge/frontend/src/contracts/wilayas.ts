// The 58 Algerian wilayas and the seven pool-balance regions. Kept in sync
// with backend/internal/core/wilayas.go.

export type Region =
  | "north"
  | "highlands"
  | "kabylie"
  | "constantine_area"
  | "oran_area"
  | "south"
  | "deep_sahara";

export interface Wilaya {
  code: number;
  name: string;
  region: Region;
}

export const WILAYAS: readonly Wilaya[] = [
  { code: 1, name: "Adrar", region: "deep_sahara" },
  { code: 2, name: "Chlef", region: "north" },
  { code: 3, name: "Laghouat", region: "highlands" },
  { code: 4, name: "Oum El Bouaghi", region: "constantine_area" },
  { code: 5, name: "Batna", region: "constantine_area" },
  { code: 6, name: "Béjaïa", region: "kabylie" },
  { code: 7, name: "Biskra", region: "south" },
  { code: 8, name: "Béchar", region: "deep_sahara" },
  { code: 9, name: "Blida", region: "north" },
  { code: 10, name: "Bouira", region: "kabylie" },
  { code: 11, name: "Tamanrasset", region: "deep_sahara" },
  { code: 12, name: "Tébessa", region: "constantine_area" },
  { code: 13, name: "Tlemcen", region: "oran_area" },
  { code: 14, name: "Tiaret", region: "highlands" },
  { code: 15, name: "Tizi Ouzou", region: "kabylie" },
  { code: 16, name: "Alger", region: "north" },
  { code: 17, name: "Djelfa", region: "highlands" },
  { code: 18, name: "Jijel", region: "constantine_area" },
  { code: 19, name: "Sétif", region: "constantine_area" },
  { code: 20, name: "Saïda", region: "highlands" },
  { code: 21, name: "Skikda", region: "constantine_area" },
  { code: 22, name: "Sidi Bel Abbès", region: "oran_area" },
  { code: 23, name: "Annaba", region: "constantine_area" },
  { code: 24, name: "Guelma", region: "constantine_area" },
  { code: 25, name: "Constantine", region: "constantine_area" },
  { code: 26, name: "Médéa", region: "highlands" },
  { code: 27, name: "Mostaganem", region: "oran_area" },
  { code: 28, name: "M'Sila", region: "highlands" },
  { code: 29, name: "Mascara", region: "oran_area" },
  { code: 30, name: "Ouargla", region: "south" },
  { code: 31, name: "Oran", region: "oran_area" },
  { code: 32, name: "El Bayadh", region: "highlands" },
  { code: 33, name: "Illizi", region: "deep_sahara" },
  { code: 34, name: "Bordj Bou Arréridj", region: "highlands" },
  { code: 35, name: "Boumerdès", region: "kabylie" },
  { code: 36, name: "El Tarf", region: "constantine_area" },
  { code: 37, name: "Tindouf", region: "deep_sahara" },
  { code: 38, name: "Tissemsilt", region: "highlands" },
  { code: 39, name: "El Oued", region: "south" },
  { code: 40, name: "Khenchela", region: "constantine_area" },
  { code: 41, name: "Souk Ahras", region: "constantine_area" },
  { code: 42, name: "Tipaza", region: "north" },
  { code: 43, name: "Mila", region: "constantine_area" },
  { code: 44, name: "Aïn Defla", region: "north" },
  { code: 45, name: "Naâma", region: "highlands" },
  { code: 46, name: "Aïn Témouchent", region: "oran_area" },
  { code: 47, name: "Ghardaïa", region: "south" },
  { code: 48, name: "Relizane", region: "oran_area" },
  { code: 49, name: "Timimoun", region: "deep_sahara" },
  { code: 50, name: "Bordj Badji Mokhtar", region: "deep_sahara" },
  { code: 51, name: "Ouled Djellal", region: "south" },
  { code: 52, name: "Béni Abbès", region: "deep_sahara" },
  { code: 53, name: "In Salah", region: "deep_sahara" },
  { code: 54, name: "In Guezzam", region: "deep_sahara" },
  { code: 55, name: "Touggourt", region: "south" },
  { code: 56, name: "Djanet", region: "deep_sahara" },
  { code: 57, name: "El M'Ghair", region: "south" },
  { code: 58, name: "El Meniaa", region: "south" },
];

export function regionForWilaya(code: number): Region | undefined {
  return WILAYAS.find((w) => w.code === code)?.region;
}

export function wilayaName(code: number): string {
  return WILAYAS.find((w) => w.code === code)?.name ?? `Wilaya ${code}`;
}
