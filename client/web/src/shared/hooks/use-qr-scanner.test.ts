import { describe, expect, it } from "vitest";

import { isReread, REREAD_GAP_MS } from "./use-qr-scanner";

describe("isReread", () => {
  const last = { value: "https://harp.hackutd.co/u/abc?k=sig", seenAt: 1000 };

  it("ignores the same code while it stays in view", () => {
    expect(isReread(last, last.value, 1000 + REREAD_GAP_MS - 1)).toBe(true);
  });

  it("reads the same code again once it has left view", () => {
    expect(isReread(last, last.value, 1000 + REREAD_GAP_MS)).toBe(false);
  });

  it("reads a different code at once", () => {
    expect(isReread(last, "https://harp.hackutd.co/u/xyz?k=sig", 1001)).toBe(
      false,
    );
  });

  it("reads anything before the first code", () => {
    expect(isReread({ value: null, seenAt: 0 }, last.value, 1)).toBe(false);
  });
});
