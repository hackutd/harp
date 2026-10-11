import { beforeEach, describe, expect, it, vi } from "vitest";

import type { SponsorApplicant } from "../applicants/types";
import {
  canNavigateNext,
  currentApplicant,
  useSponsorGradingStore,
} from "./store";

const api = vi.hoisted(() => ({
  fetchSponsorApplicants: vi.fn(),
  fetchSponsorNotes: vi.fn(),
  saveSponsorNote: vi.fn(),
  setSponsorStar: vi.fn(),
  setSponsorViewed: vi.fn(),
}));
vi.mock("../applicants/api", () => api);
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

function makeApplicant(id: string): SponsorApplicant {
  return {
    id,
    first_name: "Ada",
    last_name: "Lovelace",
    email: `${id}@utd.edu`,
    has_resume: false,
    submitted_at: null,
    checked_in: false,
    starred: false,
    viewed: false,
    responses: {},
  };
}

function page(ids: string[], next_cursor?: string) {
  return {
    status: 200,
    data: {
      applicants: ids.map(makeApplicant),
      next_cursor,
      has_more: !!next_cursor,
    },
  };
}

beforeEach(() => {
  useSponsorGradingStore.setState(
    useSponsorGradingStore.getInitialState(),
    true,
  );
  api.fetchSponsorNotes.mockResolvedValue({ status: 200, data: { notes: [] } });
});

describe("fetchQueue", () => {
  it("loads the first page and the first applicant's notes", async () => {
    api.fetchSponsorApplicants.mockResolvedValue(page(["a", "b"], "c2"));
    api.fetchSponsorNotes.mockResolvedValue({
      status: 200,
      data: {
        notes: [
          {
            author_id: "u1",
            author_email: "x@acme.com",
            notes: "hi",
            updated_at: "2026-10-01T00:00:00Z",
          },
        ],
      },
    });

    await useSponsorGradingStore
      .getState()
      .fetchQueue(new URLSearchParams({ starred: "true" }));

    const state = useSponsorGradingStore.getState();
    expect(state.applicants.map((a) => a.id)).toEqual(["a", "b"]);
    expect(state.nextCursor).toBe("c2");
    expect(state.currentIndex).toBe(0);
    expect(state.notes).toHaveLength(1);
    expect(state.params?.get("starred")).toBe("true");
    expect(api.fetchSponsorNotes).toHaveBeenCalledWith("a");
    expect(currentApplicant(state)?.id).toBe("a");
  });

  it("opens on the start applicant and keeps the page cursor out of the queue", async () => {
    api.fetchSponsorApplicants.mockResolvedValue(page(["a", "b", "c"], "c3"));

    await useSponsorGradingStore
      .getState()
      .fetchQueue(
        new URLSearchParams({ search: "ada", cursor: "c2", start: "b" }),
      );

    const state = useSponsorGradingStore.getState();
    expect(state.currentIndex).toBe(1);
    expect(api.fetchSponsorNotes).toHaveBeenCalledWith("b");
    const request: URLSearchParams =
      api.fetchSponsorApplicants.mock.calls[0][0];
    expect(request.get("cursor")).toBe("c2");
    expect(request.has("start")).toBe(false);
    expect(state.params?.get("search")).toBe("ada");
    expect(state.params?.has("cursor")).toBe(false);
  });

  it("falls back to the first applicant when start is not on the page", async () => {
    api.fetchSponsorApplicants.mockResolvedValue(page(["a", "b"]));

    await useSponsorGradingStore
      .getState()
      .fetchQueue(new URLSearchParams({ start: "zzz" }));

    expect(useSponsorGradingStore.getState().currentIndex).toBe(0);
  });

  it("sets an error when the list fails", async () => {
    api.fetchSponsorApplicants.mockResolvedValue({
      status: 500,
      error: "boom",
    });

    await useSponsorGradingStore.getState().fetchQueue(new URLSearchParams());

    expect(useSponsorGradingStore.getState().error).toBe("boom");
    expect(api.fetchSponsorNotes).not.toHaveBeenCalled();
  });

  it("ignores an aborted response", async () => {
    const controller = new AbortController();
    api.fetchSponsorApplicants.mockImplementation(async () => {
      controller.abort();
      return page(["a"]);
    });

    await useSponsorGradingStore
      .getState()
      .fetchQueue(new URLSearchParams(), controller.signal);

    expect(useSponsorGradingStore.getState().applicants).toEqual([]);
    expect(useSponsorGradingStore.getState().loading).toBe(false);
  });
});

describe("navigation", () => {
  it("steps forward and back, loading notes each time", async () => {
    api.fetchSponsorApplicants.mockResolvedValue(page(["a", "b"]));
    await useSponsorGradingStore.getState().fetchQueue(new URLSearchParams());

    await useSponsorGradingStore.getState().navigateNext();
    expect(useSponsorGradingStore.getState().currentIndex).toBe(1);
    expect(api.fetchSponsorNotes).toHaveBeenLastCalledWith("b");

    useSponsorGradingStore.getState().navigatePrev();
    expect(useSponsorGradingStore.getState().currentIndex).toBe(0);
    expect(api.fetchSponsorNotes).toHaveBeenLastCalledWith("a");
  });

  it("pulls the next page when stepping past the last loaded applicant", async () => {
    api.fetchSponsorApplicants
      .mockResolvedValueOnce(page(["a"], "c2"))
      .mockResolvedValueOnce(page(["b"]));
    await useSponsorGradingStore.getState().fetchQueue(new URLSearchParams());
    expect(canNavigateNext(useSponsorGradingStore.getState())).toBe(true);

    await useSponsorGradingStore.getState().navigateNext();

    const state = useSponsorGradingStore.getState();
    expect(state.applicants.map((a) => a.id)).toEqual(["a", "b"]);
    expect(state.currentIndex).toBe(1);
    expect(state.nextCursor).toBeNull();
    expect(canNavigateNext(state)).toBe(false);
    const params: URLSearchParams = api.fetchSponsorApplicants.mock.calls[1][0];
    expect(params.get("cursor")).toBe("c2");
  });

  it("stays put when the next page is empty", async () => {
    api.fetchSponsorApplicants
      .mockResolvedValueOnce(page(["a"], "c2"))
      .mockResolvedValueOnce(page([]));
    await useSponsorGradingStore.getState().fetchQueue(new URLSearchParams());

    await useSponsorGradingStore.getState().navigateNext();

    expect(useSponsorGradingStore.getState().currentIndex).toBe(0);
  });

  it("cannot step past the end without a cursor", async () => {
    api.fetchSponsorApplicants.mockResolvedValue(page(["a"]));
    await useSponsorGradingStore.getState().fetchQueue(new URLSearchParams());

    await useSponsorGradingStore.getState().navigateNext();

    expect(useSponsorGradingStore.getState().currentIndex).toBe(0);
    expect(api.fetchSponsorApplicants).toHaveBeenCalledTimes(1);
  });
});

describe("team marks", () => {
  beforeEach(async () => {
    api.fetchSponsorApplicants.mockResolvedValue(page(["a"]));
    await useSponsorGradingStore.getState().fetchQueue(new URLSearchParams());
  });

  it("marks viewed at once and keeps it when the save works", async () => {
    api.setSponsorViewed.mockResolvedValue({
      status: 200,
      data: { viewed: true },
    });

    await useSponsorGradingStore.getState().toggleViewed();

    expect(api.setSponsorViewed).toHaveBeenCalledWith("a", true);
    expect(currentApplicant(useSponsorGradingStore.getState())?.viewed).toBe(
      true,
    );
  });

  it("rolls a viewed mark back when the save fails", async () => {
    api.setSponsorViewed.mockResolvedValue({ status: 500, error: "boom" });

    await useSponsorGradingStore.getState().toggleViewed();

    expect(currentApplicant(useSponsorGradingStore.getState())?.viewed).toBe(
      false,
    );
  });

  it("stars and unstars", async () => {
    api.setSponsorStar.mockResolvedValue({
      status: 200,
      data: { starred: true },
    });

    await useSponsorGradingStore.getState().toggleStar();
    expect(api.setSponsorStar).toHaveBeenCalledWith("a", true);
    expect(currentApplicant(useSponsorGradingStore.getState())?.starred).toBe(
      true,
    );

    await useSponsorGradingStore.getState().toggleStar();
    expect(api.setSponsorStar).toHaveBeenLastCalledWith("a", false);
  });

  it("saves a note and takes the team's notes from the response", async () => {
    const saved = [
      {
        author_id: "u1",
        author_email: "me@acme.com",
        notes: "Strong Go",
        updated_at: "2026-10-01T00:00:00Z",
      },
    ];
    api.saveSponsorNote.mockResolvedValue({
      status: 200,
      data: { notes: saved },
    });

    await useSponsorGradingStore.getState().saveNote("Strong Go");

    expect(api.saveSponsorNote).toHaveBeenCalledWith("a", "Strong Go");
    expect(useSponsorGradingStore.getState().notes).toEqual(saved);
    expect(useSponsorGradingStore.getState().saving).toBe(false);
  });

  it("drops a note response after navigating away", async () => {
    useSponsorGradingStore.setState({
      applicants: [makeApplicant("a"), makeApplicant("b")],
    });
    let resolveSave: (value: unknown) => void = () => {};
    api.saveSponsorNote.mockImplementation(
      () => new Promise((resolve) => (resolveSave = resolve)),
    );

    const save = useSponsorGradingStore.getState().saveNote("late");
    await useSponsorGradingStore.getState().navigateNext();
    resolveSave({
      status: 200,
      data: {
        notes: [
          {
            author_id: "u1",
            author_email: "me",
            notes: "late",
            updated_at: "",
          },
        ],
      },
    });
    await save;

    expect(useSponsorGradingStore.getState().notes).toEqual([]);
  });
});
