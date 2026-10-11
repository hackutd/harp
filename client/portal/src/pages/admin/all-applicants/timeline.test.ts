import { describe, expect, it } from "vitest";

import {
  addDays,
  buildEventSeries,
  buildTimelineSeries,
  formatDayKey,
  formatHourKey,
  sumSeries,
  todayKey,
} from "./timeline";
import type { ApplicationTimelinePoint } from "./types";

function point(
  date: string,
  started: number,
  submitted: number,
): ApplicationTimelinePoint {
  return { date, started, submitted };
}

describe("addDays", () => {
  it.each([
    ["next day", "2026-09-01", 1, "2026-09-02"],
    ["month rollover", "2026-08-31", 1, "2026-09-01"],
    ["year rollover", "2026-12-31", 1, "2027-01-01"],
    ["backwards", "2026-03-01", -1, "2026-02-28"],
    ["across the DST switch", "2026-03-07", 2, "2026-03-09"],
  ])("handles %s", (_label, key, days, expected) => {
    expect(addDays(key, days)).toBe(expected);
  });
});

describe("todayKey", () => {
  it.each([
    ["UTC", "UTC", "2026-09-02"],
    ["a zone behind UTC rolls back a day", "America/Chicago", "2026-09-01"],
    ["a zone ahead of UTC", "Asia/Tokyo", "2026-09-02"],
  ])("formats %s", (_label, tz, expected) => {
    expect(todayKey(tz, new Date("2026-09-02T03:00:00Z"))).toBe(expected);
  });
});

describe("formatDayKey", () => {
  it("formats the key without shifting it by the host zone", () => {
    // Tests run in America/Chicago, where midnight UTC is the previous day.
    expect(formatDayKey("2026-09-01")).toBe("Sep 1");
  });
});

describe("buildTimelineSeries", () => {
  const points = [
    point("2026-08-20", 5, 1),
    point("2026-08-30", 2, 2),
    point("2026-09-01", 4, 3),
  ];

  it("returns nothing when there is no data", () => {
    expect(
      buildTimelineSeries([], {
        range: "all",
        cumulative: false,
        today: "2026-09-02",
      }),
    ).toEqual([]);
  });

  it("fills idle days with zeros through today", () => {
    const series = buildTimelineSeries(points, {
      range: "7d",
      cumulative: false,
      today: "2026-09-02",
    });
    expect(series).toEqual([
      point("2026-08-27", 0, 0),
      point("2026-08-28", 0, 0),
      point("2026-08-29", 0, 0),
      point("2026-08-30", 2, 2),
      point("2026-08-31", 0, 0),
      point("2026-09-01", 4, 3),
      point("2026-09-02", 0, 0),
    ]);
  });

  it("starts the all-time range at the first application", () => {
    const series = buildTimelineSeries(points, {
      range: "all",
      cumulative: false,
      today: "2026-09-02",
    });
    expect(series[0]).toEqual(point("2026-08-20", 5, 1));
    expect(series).toHaveLength(14);
    expect(sumSeries(series)).toEqual({ started: 11, submitted: 6 });
  });

  it("carries totals from before the window into cumulative mode", () => {
    const series = buildTimelineSeries(points, {
      range: "7d",
      cumulative: true,
      today: "2026-09-02",
    });
    expect(series[0]).toEqual(point("2026-08-27", 5, 1));
    expect(series.at(-1)).toEqual(point("2026-09-02", 11, 6));
  });

  it("pads before the first application when the window reaches back further", () => {
    const series = buildTimelineSeries([point("2026-09-01", 4, 3)], {
      range: "7d",
      cumulative: true,
      today: "2026-09-02",
    });
    expect(series).toHaveLength(7);
    expect(series[0]).toEqual(point("2026-08-27", 0, 0));
    expect(series.at(-1)).toEqual(point("2026-09-02", 4, 3));
  });

  it("extends past today when the server's last day is ahead of the client", () => {
    const series = buildTimelineSeries([point("2026-09-03", 1, 0)], {
      range: "7d",
      cumulative: false,
      today: "2026-09-02",
    });
    expect(series.at(-1)).toEqual(point("2026-09-03", 1, 0));
  });
});

describe("buildEventSeries", () => {
  const scans = [
    { hour: "2026-11-14T09", check_ins: 40, other_scans: 0 },
    { hour: "2026-11-14T12", check_ins: 3, other_scans: 210 },
  ];

  it("covers every hour of the configured dates, zero-filled", () => {
    const series = buildEventSeries(scans, "2026-11-14", "2026-11-15");

    expect(series).toHaveLength(48);
    expect(series[0]).toEqual({
      hour: "2026-11-14T00",
      check_ins: 0,
      other_scans: 0,
    });
    expect(series[9]).toEqual(scans[0]);
    expect(series[12]).toEqual(scans[1]);
    expect(series[47].hour).toBe("2026-11-15T23");
  });

  it("falls back to the span of the scans before the dates are set", () => {
    const series = buildEventSeries(scans, null, null);

    expect(series.map((p) => p.hour)).toEqual([
      "2026-11-14T09",
      "2026-11-14T10",
      "2026-11-14T11",
      "2026-11-14T12",
    ]);
  });

  it("is empty with no dates and no scans", () => {
    expect(buildEventSeries([], null, null)).toEqual([]);
  });

  it("crosses midnight", () => {
    expect(
      buildEventSeries(
        [
          { hour: "2026-11-14T23", check_ins: 1, other_scans: 0 },
          { hour: "2026-11-15T01", check_ins: 1, other_scans: 0 },
        ],
        null,
        null,
      ).map((p) => p.hour),
    ).toEqual(["2026-11-14T23", "2026-11-15T00", "2026-11-15T01"]);
  });
});

describe("formatHourKey", () => {
  it("shows the weekday and hour", () => {
    expect(formatHourKey("2026-11-14T14")).toBe("Sat, 2 PM");
  });
});
