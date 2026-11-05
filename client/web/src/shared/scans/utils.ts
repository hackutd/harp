import { parseScanned } from "@/shared/lib/connect-code";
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

/**
 * What a staff scanner shows for a decoded QR it doesn't send, or null for a
 * person code. Booth and other codes would only come back as "not recognized".
 */
export function unsentScanResult(text: string): ScanResult | null {
  const code = parseScanned(text);
  if (code?.kind === "user") return null;
  return {
    success: false,
    tone: "refused",
    message: code
      ? "That's a sponsor's booth code: ask them to open My Code in HARP"
      : "That isn't a HARP QR code",
  };
}

/** Maps a createScan response to the message the scanner shows staff. */
export function toScanResult(
  res: ApiResponse<Scan>,
  scanType: ScanType,
): ScanResult {
  if (res.status === 201 && res.data) {
    const queued = res.data.queue_position;
    return {
      success: true,
      tone: "success",
      message: spendsPoints(scanType.category)
        ? "Purchase complete"
        : queued
          ? `Added to the walk-in queue · #${queued}`
          : "Scanned successfully",
      scan: res.data,
    };
  }

  // The server words every refusal about the person ("Ada Lovelace hasn't
  // checked in yet"); the rest is about the scanner's own connection or account.
  const said = (fallback: string) =>
    res.error
      ? res.error.charAt(0).toUpperCase() + res.error.slice(1)
      : fallback;
  switch (res.status) {
    case 409:
      return {
        success: false,
        tone: "already",
        message: said(`Already scanned for ${scanType.display_name}`),
      };
    case 400:
    case 402:
      return {
        success: false,
        tone: "refused",
        message: said("Can't scan this code"),
      };
    case 403:
      // A bare "forbidden" comes from the role check on the scanner's own
      // account, not from anything about the hacker.
      return res.error === "forbidden"
        ? {
            success: false,
            tone: "trouble",
            message: "Your account can't record scans anymore",
          }
        : {
            success: false,
            tone: "refused",
            message: said("Can't scan this code"),
          };
    case 404:
      return {
        success: false,
        tone: "refused",
        message: "This account no longer exists",
      };
    case 401:
      return {
        success: false,
        tone: "trouble",
        message: "Your session expired: sign in again to keep scanning",
      };
    case 429:
      return {
        success: false,
        tone: "trouble",
        message: "Too many scans at once: wait a few seconds and scan again",
      };
    default:
      // Network failures land here too, so the scan may have saved anyway.
      return {
        success: false,
        tone: "trouble",
        message: spendsPoints(scanType.category)
          ? "Couldn't confirm the purchase: have them refresh their points before you charge again"
          : "Couldn't reach HARP: scan again, and if it saved you'll see it was already scanned",
      };
  }
}
