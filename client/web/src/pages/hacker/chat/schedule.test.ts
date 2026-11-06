import { describe, expect, it } from "vitest";

import type { ScheduleItem } from "@/types";

import { scheduleAnswer } from "./schedule";

// A fixed local "now": Saturday at noon in the test runner's zone.
const NOW = new Date(2026, 10, 7, 12, 0).getTime();

function event(
  name: string,
  startOffsetMin: number,
  lengthMin: number,
  location = "",
): ScheduleItem {
  const start = NOW + startOffsetMin * 60_000;
  return {
    id: name,
    event_name: name,
    description: "",
    location,
    start_time: new Date(start).toISOString(),
    end_time: new Date(start + lengthMin * 60_000).toISOString(),
    tags: [],
    created_at: "",
    updated_at: "",
  };
}

describe("scheduleAnswer", () => {
  it("says when nothing has been posted", () => {
    expect(scheduleAnswer([], NOW)).toMatch(/hasn't been posted/);
  });

  it("names what's on now and what starts next", () => {
    const answer = scheduleAnswer(
      [
        event("Lunch", 30, 60, "Cafeteria"),
        event("Hacking", -120, 600),
        event("Workshop", -10, 25, "ECSW 1.315"),
      ],
      NOW,
    );
    expect(answer).toBe(
      [
        "Happening now:",
        "• Hacking, until 8:00 PM",
        "• Workshop (ECSW 1.315), until 12:15 PM",
        "",
        "Up next in 30 minutes (12:30 PM): Lunch (Cafeteria).",
      ].join("\n"),
    );
  });

  it("lists every event that shares the next start time", () => {
    const answer = scheduleAnswer(
      [event("Talk A", 120, 30), event("Talk B", 120, 45, "Hall")],
      NOW,
    );
    expect(answer).toBe(
      [
        "Nothing is on right now.",
        "",
        "Up next at 2:00 PM:",
        "• Talk A",
        "• Talk B (Hall)",
      ].join("\n"),
    );
  });

  it("names the day for an event that isn't today", () => {
    const answer = scheduleAnswer([event("Closing", 24 * 60, 60)], NOW);
    expect(answer).toContain("Up next at Sun 12:00 PM: Closing.");
  });

  it("says when the last event is running, and when it's all over", () => {
    expect(scheduleAnswer([event("Closing", -10, 60)], NOW)).toBe(
      "Right now: Closing, until 12:50 PM.\n\nThat's the last thing on the schedule.",
    );
    expect(scheduleAnswer([event("Closing", -120, 60)], NOW)).toMatch(
      /wrapped up/,
    );
  });

  it("skips events with unreadable times", () => {
    const broken = { ...event("Broken", 10, 10), start_time: "nope" };
    expect(scheduleAnswer([broken, event("Dinner", 5, 60)], NOW)).toContain(
      "Up next in 5 minutes (12:05 PM): Dinner.",
    );
  });
});
