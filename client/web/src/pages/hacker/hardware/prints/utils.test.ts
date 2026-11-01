import { describe, expect, it } from "vitest";

import { makePrintJob } from "@/shared/lib/prints.fixtures";

import type { PrinterState, PrintsPageData } from "./types";
import { printBlockedReason, printerSummary } from "./utils";

const printer = (status: PrinterState["status"], i: number): PrinterState => ({
  id: `p${i}`,
  name: `Printer ${i}`,
  status,
});

describe("printerSummary", () => {
  it.each<[PrinterState["status"][], string]>([
    [
      ["printing", "printing", "printing", "idle", "idle", "offline"],
      "3 printing · 2 free · 1 offline",
    ],
    [["idle", "idle"], "2 free"],
    [["printing"], "1 printing"],
    [[], ""],
  ])("%j reads %s", (statuses, want) => {
    expect(printerSummary(statuses.map(printer))).toBe(want);
  });
});

describe("printBlockedReason", () => {
  const page = (overrides: Partial<PrintsPageData> = {}): PrintsPageData => ({
    jobs: [],
    schema: [],
    requests_open: true,
    checked_in: true,
    max_team_size: 4,
    max_active_jobs: 2,
    max_copies: 4,
    max_file_bytes: 50 << 20,
    bed: { x: 256, y: 256, z: 256 },
    printers: [],
    ...overrides,
  });

  it("lets a checked-in team send while prints are open", () => {
    expect(printBlockedReason(page())).toBeNull();
  });

  it("names why it can't: closed, not checked in, or at the cap", () => {
    expect(printBlockedReason(page({ requests_open: false }))).toMatch(
      /open during hacking/,
    );
    expect(printBlockedReason(page({ checked_in: false }))).toMatch(/Check in/);
    const busy = [
      makePrintJob({ id: "a", status: "queued" }),
      makePrintJob({ id: "b", status: "printing" }),
      makePrintJob({ id: "c", status: "picked_up" }),
    ];
    expect(printBlockedReason(page({ jobs: busy }))).toMatch(
      /2 prints going at once/,
    );
  });
});
