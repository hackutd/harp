import { describe, expect, it } from "vitest";

import { isChatLocked, quotaLabel } from "./utils";

// Tests run under TZ=America/Chicago (pinned in vitest.config.ts).
const NOW = Date.parse("2026-10-22T20:00:00Z"); // 3:00 PM CDT
const LATER = "2026-10-22T20:42:00Z"; // 3:42 PM CDT
const EARLIER = "2026-10-22T19:30:00Z";

describe("isChatLocked", () => {
  it.each([
    ["spent with a future reset", 0, LATER, true],
    ["spent but already reset", 0, EARLIER, false],
    ["spent with no reset time", 0, null, false],
    ["questions left", 1, LATER, false],
    ["unknown count", null, LATER, false],
    ["unparseable reset", 0, "soon", false],
  ])("%s", (_label, remaining, resetAt, expected) => {
    expect(isChatLocked(remaining, resetAt, NOW)).toBe(expected);
  });
});

describe("quotaLabel", () => {
  it.each([
    ["one left", 1, LATER, "1 question left · resets 3:42 PM"],
    ["several left", 2, LATER, "2 questions left · resets 3:42 PM"],
    ["none left", 0, LATER, "No questions left · resets 3:42 PM"],
    ["no reset time", 1, null, null],
  ])("%s", (_label, remaining, resetAt, expected) => {
    expect(quotaLabel(remaining, resetAt, 5, NOW)).toBe(expected);
  });

  it.each([
    ["no window open", null, null, 5, "5 questions left this hour"],
    ["window already reset", 0, EARLIER, 5, "5 questions left this hour"],
    ["one a hour", null, null, 1, "1 question left this hour"],
    ["spent with no reset time", 0, null, 5, null],
    ["budget not loaded", null, null, null, null],
    ["budget of 0", null, null, 0, null],
  ])("%s", (_label, remaining, resetAt, perHour, expected) => {
    expect(quotaLabel(remaining, resetAt, perHour, NOW)).toBe(expected);
  });
});
