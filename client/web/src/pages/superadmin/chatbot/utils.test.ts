import { describe, expect, it } from "vitest";

import { assistantStatus, hackerpackIsStale, hackerpackSummary } from "./utils";

describe("assistantStatus", () => {
  it("is off without a server key, whatever the budget", () => {
    expect(assistantStatus(true, 5, false)).toMatch(
      /^Off: the server has no Gemini/,
    );
  });

  it("is off when switched off, whatever the budget", () => {
    expect(assistantStatus(false, 5, true)).toMatch(/^Off: switched off/);
  });

  it("is off at a budget of 0", () => {
    expect(assistantStatus(true, 0, true)).toBe(
      "Off: hackers don't see the assistant.",
    );
  });

  it("states the budget when on", () => {
    expect(assistantStatus(true, 1, true)).toBe(
      "On: each person can ask 1 question per hour.",
    );
    expect(assistantStatus(true, 2, true)).toBe(
      "On: each person can ask 2 questions per hour.",
    );
  });
});

describe("hackerpackSummary", () => {
  it("says when it has never been read", () => {
    expect(hackerpackSummary(null)).toMatch(/^Not read yet/);
    expect(
      hackerpackSummary({
        url: "",
        refreshed_at: null,
        source_url: "",
        pages: [],
        total_chars: 0,
        warnings: [],
      }),
    ).toMatch(/^Not read yet/);
  });

  it("counts pages and characters", () => {
    const summary = hackerpackSummary({
      url: "https://x.notion.site/a",
      refreshed_at: "2026-11-06T22:12:00Z",
      source_url: "https://x.notion.site/a",
      pages: [
        { title: "Food", url: "", text: "a" },
        { title: "Wi-Fi", url: "", text: "b" },
      ],
      total_chars: 41203,
      warnings: [],
    });
    expect(summary).toMatch(
      /^Read Nov \d+, \d+:\d{2} [AP]M · 2 pages · 41,203 characters$/,
    );
  });
});

describe("hackerpackIsStale", () => {
  const read = {
    url: "https://x.notion.site/a",
    refreshed_at: "2026-11-06T22:12:00Z",
    source_url: "https://x.notion.site/a",
    pages: [],
    total_chars: 0,
    warnings: [],
  };

  it("is stale only once the saved link differs from the one read", () => {
    expect(hackerpackIsStale(read)).toBe(false);
    expect(hackerpackIsStale({ ...read, url: "https://y.notion.site/b" })).toBe(
      true,
    );
    expect(
      hackerpackIsStale({ ...read, refreshed_at: null, source_url: "" }),
    ).toBe(false);
    expect(hackerpackIsStale(null)).toBe(false);
  });
});
