import { describe, expect, it } from "vitest";

import type { Scan, ScanType } from "./types";
import { formatPointsDelta, toScanResult } from "./utils";

const meal: ScanType = {
  name: "lunch",
  display_name: "Lunch",
  category: "meal",
  is_active: true,
  points: 5,
};
const shop: ScanType = { ...meal, name: "sticker", category: "shop" };
const scan = { id: "s1" } as Scan;

describe("toScanResult", () => {
  it.each<[string, Parameters<typeof toScanResult>[0], ScanType, string]>([
    ["award", { status: 201, data: scan }, meal, "Scanned successfully"],
    ["purchase", { status: 201, data: scan }, shop, "Purchase complete"],
    [
      "unknown user",
      { status: 404 },
      meal,
      "User not found — QR code not recognized",
    ],
    ["duplicate", { status: 409 }, meal, "Already scanned for Lunch"],
    [
      "role 403",
      { status: 403, error: "forbidden" },
      meal,
      "User must check in first",
    ],
    [
      "reasoned 403",
      { status: 403, error: "rsvp declined" },
      meal,
      "rsvp declined",
    ],
    ["no points", { status: 402 }, shop, "Insufficient points"],
    [
      "unsigned code",
      {
        status: 400,
        error: "QR code not recognized: ask them to open their code in HARP",
      },
      meal,
      "QR code not recognized: ask them to open their code in HARP",
    ],
    ["other", { status: 500, error: "boom" }, meal, "boom"],
  ])("%s", (_, res, scanType, message) => {
    const result = toScanResult(res, scanType);
    expect(result.message).toBe(message);
    expect(result.success).toBe(res.status === 201);
  });
});

describe("formatPointsDelta", () => {
  it("signs by category", () => {
    expect(formatPointsDelta(meal)).toBe("+5");
    expect(formatPointsDelta(shop)).toBe("−5");
    expect(formatPointsDelta({ ...meal, points: 0 })).toBe("0");
  });
});
