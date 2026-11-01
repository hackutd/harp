import { describe, expect, it } from "vitest";

import type { PrintJob } from "@/shared/lib/prints";

import { actionsFor, isRunningOver, printProgress } from "./utils";

const running = {
  status: "printing",
  started_at: "2026-11-07T20:00:00Z",
  est_minutes: 60,
} as PrintJob;
const at = (iso: string) => new Date(iso).getTime();

describe("actionsFor", () => {
  it.each([
    ["pending", ["approve", "changes", "reject"]],
    ["queued", ["start", "changes", "reject"]],
    ["printing", ["done", "retry", "changes"]],
    ["ready", ["pickup"]],
    ["picked_up", []],
    ["cancelled", []],
  ] as const)("%s", (status, want) => {
    expect(actionsFor(status)).toEqual(want);
  });
});

describe("printProgress", () => {
  it.each([
    ["2026-11-07T19:59:00Z", 0],
    ["2026-11-07T20:15:00Z", 25],
    ["2026-11-07T21:30:00Z", 100],
  ])("at %s is %i%%", (now, want) => {
    expect(printProgress(running, at(now))).toBe(want);
  });

  it("is 0 without an estimate", () => {
    expect(printProgress({ ...running, est_minutes: null })).toBe(0);
  });
});

describe("isRunningOver", () => {
  it("flips once the estimate passes", () => {
    expect(isRunningOver(running, at("2026-11-07T20:59:00Z"))).toBe(false);
    expect(isRunningOver(running, at("2026-11-07T21:01:00Z"))).toBe(true);
  });

  it("only applies while printing", () => {
    const ready = { ...running, status: "ready" } as PrintJob;
    expect(isRunningOver(ready, at("2026-11-07T23:00:00Z"))).toBe(false);
  });
});
