import type { Region } from "../contracts/wilayas";

export type SourceType = "original_photo" | "family_archive" | "internet_hard";
export type Difficulty = "easy" | "medium" | "hard";
export type ImageStatus = "PENDING_REVIEW" | "READY" | "REJECTED" | "RETIRED";

export interface AutoFlag {
  code: string;
  detail?: string;
  image_id?: string;
  match_image_id?: string;
  [key: string]: unknown;
}

export interface AuthorImageRow {
  id: string;
  author: string;
  place_name: string;
  wilaya: number;
  region: Region;
  source_type: SourceType;
  difficulty: Difficulty;
  status: ImageStatus;
  auto_flags: AutoFlag[];
  reviewer_notes: string;
  created_at: string;
  width: number;
  height: number;
}

export interface UploadedImage {
  id: string;
  status: ImageStatus;
  author: string;
  width: number;
  height: number;
  auto_flags: AutoFlag[];
}

export interface UploadResponse {
  image: UploadedImage;
}

export const SOURCE_LABELS: Record<SourceType, string> = {
  original_photo: "Original photo",
  family_archive: "Family / archive",
  internet_hard: "Hard internet find",
};

export const DIFFICULTY_LABELS: Record<Difficulty, string> = {
  easy: "Easy",
  medium: "Medium",
  hard: "Hard",
};

export function flagText(flag: AutoFlag): string {
  switch (flag.code) {
    case "low_recommended_res":
      return "Low resolution (under 1920 px long edge)";
    case "near_duplicate":
      return "Near-duplicate of an existing photo";
    case "exif_gps_mismatch":
      return "EXIF GPS differs from the typed camera pin";
    case "exif_year_mismatch":
      return "EXIF date year differs from the typed year";
    case "missing_exif_on_original":
      return "No EXIF date or GPS on an original photo";
    default:
      return flag.code.replace(/_/g, " ");
  }
}
