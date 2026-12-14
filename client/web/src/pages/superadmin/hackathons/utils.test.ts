import { describe, expect, it } from "vitest";

import { formatHackathonDates } from "./utils";

describe("formatHackathonDates", () => {
  it.each([
    ["2026-11-14", "2026-11-16", "Nov 14, 2026 – Nov 16, 2026"],
    ["2026-11-14", null, "Nov 14, 2026"],
    [null, "2026-11-16", "Nov 16, 2026"],
    [null, null, "Dates not set"],
    ["", "", "Dates not set"],
  ])("formats %s to %s as %s", (start, end, want) => {
    expect(formatHackathonDates(start, end)).toBe(want);
  });
});
