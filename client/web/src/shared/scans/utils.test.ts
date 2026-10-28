import { describe, expect, it } from "vitest";

import type { Scan, ScanTone, ScanType } from "./types";
import { formatPointsDelta, toScanResult, unsentScanResult } from "./utils";

const meal: ScanType = {
  name: "lunch",
  display_name: "Lunch",
  category: "meal",
  is_active: true,
  points: 5,
};
const shop: ScanType = { ...meal, name: "sticker", category: "shop" };
const walkIn: ScanType = { ...meal, name: "walk_in", category: "walk_in" };
const scan = { id: "s1" } as Scan;

describe("toScanResult", () => {
  it.each<
    [string, Parameters<typeof toScanResult>[0], ScanType, ScanTone, string]
  >([
    [
      "award",
      { status: 201, data: scan },
      meal,
      "success",
      "Scanned successfully",
    ],
    [
      "purchase",
      { status: 201, data: scan },
      shop,
      "success",
      "Purchase complete",
    ],
    [
      "walk-in joins the queue",
      { status: 201, data: { ...scan, queue_position: 23 } },
      walkIn,
      "success",
      "Added to the walk-in queue · #23",
    ],
    [
      "deleted account",
      { status: 404, error: "not found" },
      meal,
      "refused",
      "This account no longer exists",
    ],
    [
      "duplicate names the person",
      { status: 409, error: "Ada Lovelace was already scanned for Lunch" },
      meal,
      "already",
      "Ada Lovelace was already scanned for Lunch",
    ],
    [
      "bare duplicate",
      { status: 409 },
      meal,
      "already",
      "Already scanned for Lunch",
    ],
    [
      "role 403 is the scanner's account",
      { status: 403, error: "forbidden" },
      meal,
      "trouble",
      "Your account can't record scans anymore",
    ],
    [
      "reasoned 403",
      { status: 403, error: "Ada declined their spot" },
      meal,
      "refused",
      "Ada declined their spot",
    ],
    [
      "short on points",
      { status: 402, error: "Ada has 5 Points: Sticker costs 10" },
      shop,
      "refused",
      "Ada has 5 Points: Sticker costs 10",
    ],
    [
      "lowercase server message",
      { status: 400, error: "this scan type no longer exists: pick another" },
      meal,
      "refused",
      "This scan type no longer exists: pick another",
    ],
    [
      "expired session",
      { status: 401, error: "unauthorized" },
      meal,
      "trouble",
      "Your session expired: sign in again to keep scanning",
    ],
    [
      "rate limited",
      { status: 429, error: "rate limit exceeded, retry after: 5s" },
      meal,
      "trouble",
      "Too many scans at once: wait a few seconds and scan again",
    ],
    [
      "no connection",
      { status: 500, error: "Failed to fetch" },
      meal,
      "trouble",
      "Couldn't reach HARP: scan again, and if it saved you'll see it was already scanned",
    ],
    [
      "no connection on a purchase",
      { status: 500, error: "Load failed" },
      shop,
      "trouble",
      "Couldn't confirm the purchase: have them refresh their points before you charge again",
    ],
  ])("%s", (_, res, scanType, tone, message) => {
    const result = toScanResult(res, scanType);
    expect(result.message).toBe(message);
    expect(result.tone).toBe(tone);
    expect(result.success).toBe(res.status === 201);
  });
});

describe("unsentScanResult", () => {
  const id = "0b7a3c4e-1f2d-4e5a-9b6c-7d8e9f0a1b2c";

  it("sends person codes", () => {
    expect(
      unsentScanResult(`https://harp.hackutd.co/u/${id}?k=abc`),
    ).toBeNull();
    // A bare ID goes too, for the server to refuse as unsigned.
    expect(unsentScanResult(id)).toBeNull();
  });

  it("stops booth codes and anything else on the device", () => {
    expect(unsentScanResult(`https://harp.hackutd.co/s/${id}`)?.message).toBe(
      "That's a sponsor's booth code: ask them to open My Code in HARP",
    );
    expect(unsentScanResult("WIFI:S:venue;T:WPA;P:secret;;")?.message).toBe(
      "That isn't a HARP QR code",
    );
    expect(unsentScanResult("")?.tone).toBe("refused");
  });
});

describe("formatPointsDelta", () => {
  it("signs by category", () => {
    expect(formatPointsDelta(meal)).toBe("+5");
    expect(formatPointsDelta(shop)).toBe("−5");
    expect(formatPointsDelta({ ...meal, points: 0 })).toBe("0");
  });
});
