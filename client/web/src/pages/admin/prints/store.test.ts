import { beforeEach, describe, expect, it, vi } from "vitest";

import { makePrintJob } from "@/shared/lib/prints.fixtures";

import { usePrintsStore } from "./store";
import type { PrintJobList } from "./types";

const api = vi.hoisted(() => ({
  fetchPrintJobs: vi.fn(),
  actOnPrint: vi.fn(),
  createPrinter: vi.fn(),
  updatePrinter: vi.fn(),
  deletePrinter: vi.fn(),
  setPrintRequestsOpen: vi.fn(),
  savePrintBedSize: vi.fn(),
}));
vi.mock("./api", () => api);

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

function list(overrides: Partial<PrintJobList> = {}): PrintJobList {
  return {
    jobs: [makePrintJob()],
    counts: { review: 1, changes: 0, queue: 0, printing: 0, ready: 0, done: 0 },
    printing: [],
    printers: [],
    schema: [],
    requests_open: true,
    bed: { x: 250, y: 210, z: 220 },
    ...overrides,
  };
}

beforeEach(() => {
  usePrintsStore.setState(usePrintsStore.getInitialState(), true);
});

describe("fetchJobs", () => {
  it("loads the tab, the board and the settings", async () => {
    api.fetchPrintJobs.mockResolvedValue({ status: 200, data: list() });
    await usePrintsStore.getState().fetchJobs();

    const s = usePrintsStore.getState();
    expect(api.fetchPrintJobs).toHaveBeenCalledWith("review", "", undefined);
    expect(s.jobs).toHaveLength(1);
    expect(s.requestsOpen).toBe(true);
    expect(s.bed).toEqual({ x: 250, y: 210, z: 220 });
    expect(s.loading).toBe(false);
  });

  it("drops a response for a tab the desk has since left", async () => {
    let resolve!: (v: unknown) => void;
    api.fetchPrintJobs.mockReturnValueOnce(new Promise((r) => (resolve = r)));
    const stale = usePrintsStore.getState().fetchJobs();
    usePrintsStore.setState({ filter: "queue" });
    resolve({ status: 200, data: list() });
    await stale;
    expect(usePrintsStore.getState().jobs).toEqual([]);
  });

  it("keeps the list on screen when a poll fails", async () => {
    usePrintsStore.setState({ jobs: [makePrintJob()] });
    api.fetchPrintJobs.mockResolvedValue({ status: 500, error: "down" });
    await usePrintsStore.getState().fetchJobs(undefined, true);
    expect(usePrintsStore.getState().jobs).toHaveLength(1);
    expect(toast.error).not.toHaveBeenCalled();
  });
});

describe("act", () => {
  it("refreshes after a done action", async () => {
    api.actOnPrint.mockResolvedValue({
      status: 200,
      data: { job: makePrintJob() },
    });
    api.fetchPrintJobs.mockResolvedValue({ status: 200, data: list() });

    const result = await usePrintsStore
      .getState()
      .act("job-1", "start", { printer_id: "p1", est_minutes: 90 });
    expect(result).toBe("done");
    expect(api.actOnPrint).toHaveBeenCalledWith("job-1", "start", {
      printer_id: "p1",
      est_minutes: 90,
    });
    expect(toast.success).toHaveBeenCalledWith("Print started");
    expect(api.fetchPrintJobs).toHaveBeenCalled();
  });

  it("reloads and reports moved on a conflict", async () => {
    api.actOnPrint.mockResolvedValue({ status: 409, error: "printer busy" });
    api.fetchPrintJobs.mockResolvedValue({ status: 200, data: list() });

    expect(await usePrintsStore.getState().act("job-1", "start")).toBe("moved");
    expect(toast.error).toHaveBeenCalled();
    expect(api.fetchPrintJobs).toHaveBeenCalled();
  });

  it("leaves the dialog open on a bad request", async () => {
    api.actOnPrint.mockResolvedValue({ status: 400, error: "say why" });
    expect(await usePrintsStore.getState().act("job-1", "changes")).toBe(
      "failed",
    );
    expect(api.fetchPrintJobs).not.toHaveBeenCalled();
  });
});

describe("setRequestsOpen", () => {
  it("rolls the switch back when saving fails", async () => {
    api.setPrintRequestsOpen.mockResolvedValue({ status: 500, error: "no" });
    await usePrintsStore.getState().setRequestsOpen(true);
    expect(usePrintsStore.getState().requestsOpen).toBe(false);
  });
});
