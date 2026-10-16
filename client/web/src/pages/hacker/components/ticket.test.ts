import { describe, expect, it } from "vitest";

import type { Application } from "@/types";

import { ticketDate, ticketFor } from "./ticket";

describe("ticketDate", () => {
  it("joins a same-month range", () => {
    expect(ticketDate("2026-11-07", "2026-11-08")).toBe("November 7-8");
  });

  it("spells out both months across a month boundary", () => {
    expect(ticketDate("2026-10-31", "2026-11-01")).toBe(
      "October 31 - November 1",
    );
  });

  it("falls back to the start day, or nothing without one", () => {
    expect(ticketDate("2026-11-07", null)).toBe("November 7");
    expect(ticketDate(null, "2026-11-08")).toBeNull();
  });
});

describe("ticketFor", () => {
  const app = (responses: Record<string, unknown>) =>
    ({ id: "3f9a2c1b-0000-4000-8000-000000000000", responses }) as Application;

  it("prints the full name and a code from the id", () => {
    expect(
      ticketFor(app({ first_name: " Ada ", last_name: "Lovelace" })),
    ).toEqual({ name: "Ada Lovelace", code: "3F9A2C", walkIn: false });
  });

  it("falls back to Hacker without a name", () => {
    expect(ticketFor(app({})).name).toBe("Hacker");
  });

  it("marks promoted walk-ins", () => {
    expect(ticketFor({ ...app({}), promoted_walk_in: true }).walkIn).toBe(true);
  });
});
