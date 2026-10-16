import type { ApiResponse } from "@/types";

import type { Scan, ScanResult, ScanType, ScanTypeCategory } from "./types";

/** Shop scans spend a hacker's points; every other category awards them. */
export function spendsPoints(category: ScanTypeCategory): boolean {
  return category === "shop";
}

/** The signed change a scan of this type applies to a hacker's balance. */
export function formatPointsDelta(scanType: ScanType): string {
  if (!scanType.points) return "0";
  return spendsPoints(scanType.category)
    ? `−${scanType.points}`
    : `+${scanType.points}`;
}

/** Maps a createScan response to the message the scanner shows staff. */
export function toScanResult(
  res: ApiResponse<Scan>,
  scanType: ScanType,
): ScanResult {
  if (res.status === 201 && res.data) {
    return {
      success: true,
      message: spendsPoints(scanType.category)
        ? "Purchase complete"
        : "Scanned successfully",
      scan: res.data,
    };
  }

  let message = res.error || "Failed to create scan";
  if (res.status === 404) {
    message = "User not found — QR code not recognized";
  } else if (res.status === 409) {
    message = `Already scanned for ${scanType.display_name}`;
  } else if (res.status === 403) {
    // The scan endpoints send a real reason ("rsvp declined", "not accepted
    // (status: waitlisted)"); only generic 403s from the role middleware
    // fall back to the opaque "forbidden" body.
    message =
      res.error && res.error !== "forbidden"
        ? res.error
        : "User must check in first";
  } else if (res.status === 402) {
    message = res.error || "Insufficient points";
  }
  return { success: false, message };
}
