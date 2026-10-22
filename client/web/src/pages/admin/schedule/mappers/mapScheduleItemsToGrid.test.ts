import { describe, expect, it } from "vitest";

import type { ScheduleResponseItem } from "../api";
import {
  layoutDayLanes,
  mapScheduleItemsToGrid,
  toDaySegments,
} from "./mapScheduleItemsToGrid";

// Tests run under TZ=America/Chicago (pinned in vitest.config.ts).
// March 2026 dates are after DST starts (Mar 8), so Chicago = CDT = UTC-5.

function item(
  overrides: Partial<ScheduleResponseItem> = {},
): ScheduleResponseItem {
  return {
    id: "evt-1",
    event_name: "Check-in",
    description: "Get your badge",
    start_time: "2026-03-14T15:00:00Z", // 10:00 AM CDT
    end_time: "2026-03-14T17:00:00Z", // 12:00 PM CDT
    location: "Lobby",
    tags: [],
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

const scheduleDays = [
  new Date(2026, 2, 13),
  new Date(2026, 2, 14),
  new Date(2026, 2, 15),
];

describe("mapScheduleItemsToGrid", () => {
  it("maps an instant to its local day column and minutes", () => {
    // 2026-03-14T15:00:00Z → 10:00 AM CDT (UTC-5) → 600..720
    const result = mapScheduleItemsToGrid([item()], scheduleDays);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      id: "evt-1",
      dayIndex: 1,
      startMinute: 600,
      endMinute: 720,
      title: "Check-in",
      location: "Lobby",
      details: "Get your badge",
      tags: [],
    });
  });

  it("keeps exact minutes off the quarter-hour grid", () => {
    // 10:00–10:10 local
    const result = mapScheduleItemsToGrid(
      [
        item({
          id: "short",
          start_time: "2026-03-14T15:00:00Z",
          end_time: "2026-03-14T15:10:00Z",
        }),
      ],
      scheduleDays,
    );
    expect(result[0].startMinute).toBe(600);
    expect(result[0].endMinute).toBe(610);
  });

  it("keeps an event that ends exactly at midnight", () => {
    // 10:00 PM – 12:00 AM CDT → 1320..1440
    const result = mapScheduleItemsToGrid(
      [
        item({
          start_time: "2026-03-15T03:00:00Z",
          end_time: "2026-03-15T05:00:00Z",
        }),
      ],
      scheduleDays,
    );
    expect(result[0]).toMatchObject({
      dayIndex: 1,
      startMinute: 1320,
      endMinute: 1440,
    });
  });

  it("keeps overlapping events on the same day as separate grid items", () => {
    const result = mapScheduleItemsToGrid(
      [
        item({
          id: "a",
          start_time: "2026-03-14T16:00:00Z",
          end_time: "2026-03-14T18:00:00Z",
        }),
        item({
          id: "b",
          start_time: "2026-03-14T17:00:00Z",
          end_time: "2026-03-14T19:00:00Z",
        }),
      ],
      scheduleDays,
    );
    expect(result.map((r) => r.id)).toEqual(["a", "b"]);
    expect(new Set(result.map((r) => r.dayIndex))).toEqual(new Set([1]));
  });

  it.each([
    ["end-before-start", "2026-03-14T21:00:00Z", "2026-03-14T20:00:00Z"],
    ["invalid start timestamp", "not-a-date", "2026-03-14T21:00:00Z"],
    ["invalid end timestamp", "2026-03-14T21:00:00Z", ""],
  ])("drops %s events per product rules", (_label, start, end) => {
    expect(
      mapScheduleItemsToGrid(
        [item({ id: "x", start_time: start, end_time: end })],
        scheduleDays,
      ),
    ).toEqual([]);
  });

  it("drops events whose local day is not in the configured schedule days", () => {
    const result = mapScheduleItemsToGrid(
      [item({ id: "outside" })],
      [new Date(2026, 2, 13)],
    );
    expect(result).toEqual([]);
  });

  it("keeps an overnight event on its start day with an end past 1440", () => {
    // 11:30 PM Mar 14 – 12:30 AM Mar 15 CDT
    const result = mapScheduleItemsToGrid(
      [
        item({
          id: "late",
          start_time: "2026-03-15T04:30:00Z",
          end_time: "2026-03-15T05:30:00Z",
        }),
      ],
      scheduleDays,
    );
    expect(result[0]).toMatchObject({
      dayIndex: 1,
      startMinute: 1410,
      endMinute: 1470,
    });
  });

  it("preserves tags when provided", () => {
    const result = mapScheduleItemsToGrid(
      [item({ id: "t", tags: ["Food"] })],
      scheduleDays,
    );
    expect(result[0].tags).toEqual(["Food"]);
  });
});

describe("toDaySegments", () => {
  const base = mapScheduleItemsToGrid([item()], scheduleDays)[0];

  it("keeps a same-day event as one segment", () => {
    expect(toDaySegments(base)).toMatchObject([
      { dayIndex: 1, startMinute: 600, endMinute: 720 },
    ]);
  });

  it("does not spill an event ending exactly at midnight", () => {
    const item = { ...base, startMinute: 1320, endMinute: 1440 };
    expect(toDaySegments(item)).toHaveLength(1);
  });

  it("splits an overnight event across the two day columns", () => {
    const item = { ...base, startMinute: 1410, endMinute: 1470 };
    expect(toDaySegments(item)).toMatchObject([
      { dayIndex: 1, startMinute: 1410, endMinute: 1440 },
      { dayIndex: 2, startMinute: 0, endMinute: 30 },
    ]);
  });
});

describe("layoutDayLanes", () => {
  const base = mapScheduleItemsToGrid([item()], scheduleDays)[0];
  const seg = (id: string, startMinute: number, endMinute: number) => ({
    item: { ...base, id },
    dayIndex: 1,
    startMinute,
    endMinute,
  });
  const lanesById = (result: ReturnType<typeof layoutDayLanes>) =>
    Object.fromEntries(
      result.placed.map(({ segment, lane }) => [segment.item.id, lane]),
    );

  it("stacks overlapping events and reuses a lane once it frees up", () => {
    const result = layoutDayLanes([
      seg("lunch", 720, 780),
      seg("checkin", 540, 600),
      seg("workshopA", 570, 690),
      seg("workshopB", 580, 620),
    ]);
    expect(lanesById(result)).toEqual({
      checkin: 0,
      workshopA: 1,
      workshopB: 2,
      lunch: 0,
    });
    expect(result.laneCount).toBe(3);
  });

  it("lets back-to-back events share a lane", () => {
    const result = layoutDayLanes([seg("a", 540, 600), seg("b", 600, 660)]);
    expect(lanesById(result)).toEqual({ a: 0, b: 0 });
    expect(result.laneCount).toBe(1);
  });

  it("has no lanes for an empty day", () => {
    expect(layoutDayLanes([]).laneCount).toBe(0);
  });
});
