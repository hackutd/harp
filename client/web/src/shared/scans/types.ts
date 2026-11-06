export type ScanTypeCategory =
  | "check_in"
  | "meal"
  | "swag"
  | "other"
  | "walk_in"
  | "shop"
  | "ctf"
  | "workshop"
  | "fun";

export interface ScanType {
  name: string;
  display_name: string;
  category: ScanTypeCategory;
  is_active: boolean;
  points: number;
}

export interface Scan {
  id: string;
  user_id: string;
  scan_type: string;
  /** Null once the staff account that performed the scan is deleted. */
  scanned_by: string | null;
  points: number;
  scanned_at: string;
  created_at: string;
  /** Remaining points balance; present only on shop scans. */
  balance?: number;
  /** Hacker's meal group; assigned on check-in scans, echoed on others. */
  meal_group?: string;
  /** Who was scanned, so staff can check the code against the face. */
  person?: ScannedPerson;
  /** Their walk-in queue spot; present only when a walk-in scan adds them. */
  queue_position?: number;
}

export interface ScannedPerson {
  /** Their name from the application, or their email if they never applied. */
  name: string;
  photo_url?: string;
  /** Their application gives an age under 18; the age when they applied, so check ID. */
  under_18?: boolean;
}

export interface ScanStat {
  scan_type: string;
  count: number;
}

export interface ScanTypesResponse {
  scan_types: ScanType[];
}

export interface ScanStatsResponse {
  stats: ScanStat[];
}

/**
 * How a scan result reads: "already" is a repeat (nothing new happened),
 * "refused" is about the person, "trouble" is the scanner's own connection or
 * account.
 */
export type ScanTone = "success" | "already" | "refused" | "trouble";

export interface ScanResult {
  success: boolean;
  tone: ScanTone;
  message: string;
  scan?: Scan;
}
