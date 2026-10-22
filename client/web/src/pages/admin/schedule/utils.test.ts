import { describe, expect, it } from "vitest";

import {
  dateForMinute,
  formatDayHeader,
  formatDuration,
  formatMinuteTime,
  getDateRange,
  MINUTES_PER_DAY,
  parseTimeCandidates,
} from "./utils";

// Tests run under TZ=America/Chicago (pinned in vitest.config.ts), so local-time
// expectations below are deterministic on any host machine.

describe("getDateRange", () => {
  it.each([
    ["single day", "2026-03-14", "2026-03-14", 1],
    ["two days", "2026-03-14", "2026-03-15", 2],
    ["full week inclusive", "2026-03-14", "2026-03-20", 7],
    ["month boundary", "2026-02-28", "2026-03-02", 3],
  ])("expands %s inclusively (%i days)", (_label, start, end, expected) => {
    const days = getDateRange(
      new Date(`${start}T00:00:00`),
      new Date(`${end}T00:00:00`),
    );
    expect(days).toHaveLength(expected);
    expect(days[0]).toEqual(new Date(`${start}T00:00:00`));
    expect(days[days.length - 1]).toEqual(new Date(`${end}T00:00:00`));
  });

  it("returns every configured day without gaps", () => {
    const days = getDateRange(new Date(2026, 2, 14), new Date(2026, 2, 16));
    const keys = days.map((d) => d.getDate());
    expect(keys).toEqual([14, 15, 16]);
  });

  it("returns an empty range when start is after end", () => {
    const days = getDateRange(new Date(2026, 2, 16), new Date(2026, 2, 14));
    expect(days).toEqual([]);
  });
});

describe("formatDayHeader", () => {
  it("renders a weekday/month/day label at local time", () => {
    // March 14 2026 is a Saturday.
    expect(formatDayHeader(new Date(2026, 2, 14))).toBe("Sat, Mar 14");
  });
});

describe("formatMinuteTime", () => {
  it.each([
    [0, "12:00 AM"],
    [12, "12:12 AM"],
    [60, "1:00 AM"],
    [285, "4:45 AM"],
    [719, "11:59 AM"],
    [720, "12:00 PM"],
    [732, "12:12 PM"],
    [1080, "6:00 PM"],
    [1439, "11:59 PM"],
  ])("minute %i renders as %s", (minute, expected) => {
    expect(formatMinuteTime(minute)).toBe(expected);
  });

  it("wraps overnight minutes onto the next day's clock", () => {
    expect(formatMinuteTime(MINUTES_PER_DAY)).toBe("12:00 AM");
    expect(formatMinuteTime(MINUTES_PER_DAY + 30)).toBe("12:30 AM");
    expect(formatMinuteTime(-5)).toBe("11:55 PM");
  });
});

describe("formatDuration", () => {
  it.each([
    [30, "30 min"],
    [60, "1 hr"],
    [90, "1 hr 30 min"],
  ])("%i minutes reads as %s", (minutes, expected) => {
    expect(formatDuration(minutes)).toBe(expected);
  });
});

describe("parseTimeCandidates", () => {
  it.each([
    ["9", [540, 1260]],
    ["12", [0, 720]],
    ["12:12", [12, 732]],
    ["930", [570, 1290]],
    ["9pm", [1260]],
    ["9:30 a.m.", [570]],
    ["12am", [0]],
    ["12 PM", [720]],
    ["21:15", [1275]],
    ["0:05", [5]],
  ])("reads %s", (text, expected) => {
    expect(parseTimeCandidates(text)).toEqual(expected);
  });

  it.each(["", "abc", "25", "9:75", "13pm", "0am", "9:3"])(
    "rejects %s",
    (text) => {
      expect(parseTimeCandidates(text)).toEqual([]);
    },
  );
});

describe("dateForMinute", () => {
  it("builds a local-time Date from a day column and minute of day", () => {
    const day = new Date(2026, 2, 14);
    expect(dateForMinute(day, 600)).toEqual(new Date(2026, 2, 14, 10, 0));
    expect(dateForMinute(day, 612)).toEqual(new Date(2026, 2, 14, 10, 12));
    expect(dateForMinute(day, 1439)).toEqual(new Date(2026, 2, 14, 23, 59));
  });

  it("rolls minutes past the end of the day onto the next day", () => {
    const day = new Date(2026, 2, 14);
    expect(dateForMinute(day, MINUTES_PER_DAY)).toEqual(
      new Date(2026, 2, 15, 0, 0),
    );
    expect(dateForMinute(day, MINUTES_PER_DAY + 30)).toEqual(
      new Date(2026, 2, 15, 0, 30),
    );
  });
});
