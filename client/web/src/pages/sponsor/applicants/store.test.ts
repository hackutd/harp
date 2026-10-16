import { beforeEach, describe, expect, it, vi } from "vitest";

import { useSponsorApplicantsStore } from "./store";
import type { SponsorApplicant } from "./types";

const api = vi.hoisted(() => ({
  fetchSponsorApplicants: vi.fn(),
  fetchSponsorConfig: vi.fn(),
  fetchSponsorStats: vi.fn(),
  setSponsorStar: vi.fn(),
  setSponsorViewed: vi.fn(),
}));
vi.mock("./api", () => api);

function makeApplicant(id: string): SponsorApplicant {
  return {
    id,
    first_name: "Ada",
    last_name: "Lovelace",
    email: `${id}@utd.edu`,
    has_resume: true,
    checked_in: false,
    starred: false,
    viewed: false,
    submitted_at: null,
    responses: { major: "CS" },
  };
}

beforeEach(() => {
  useSponsorApplicantsStore.setState(
    useSponsorApplicantsStore.getInitialState(),
    true,
  );
});

describe("fetchApplicants", () => {
  it("loads a page and remembers the filters", async () => {
    api.fetchSponsorApplicants.mockResolvedValue({
      status: 200,
      data: {
        applicants: [makeApplicant("a1")],
        next_cursor: "n",
        has_more: true,
        total_count: 86,
        resume_count: 74,
      },
    });

    await useSponsorApplicantsStore
      .getState()
      .fetchApplicants({ checkedIn: true });

    const state = useSponsorApplicantsStore.getState();
    expect(state.applicants.map((a) => a.id)).toEqual(["a1"]);
    expect(state.nextCursor).toBe("n");
    expect(state.totalCount).toBe(86);
    expect(state.resumeCount).toBe(74);
    expect(state.prevCursor).toBeNull();
    expect(state.query.checkedIn).toBe(true);
    expect(state.loading).toBe(false);
    const params: URLSearchParams = api.fetchSponsorApplicants.mock.calls[0][0];
    expect(params.get("checked_in")).toBe("true");
  });

  it("keeps the query when paging", async () => {
    api.fetchSponsorApplicants.mockResolvedValue({
      status: 200,
      data: { applicants: [], has_more: false },
    });
    useSponsorApplicantsStore.setState({
      query: {
        search: "ada",
        checkedIn: null,
        starred: false,
        viewed: null,
        booth: false,
        priority: false,
        interest: false,
        status: null,
        filters: {},
      },
    });

    await useSponsorApplicantsStore
      .getState()
      .fetchApplicants(undefined, { cursor: "c1" });

    const params: URLSearchParams = api.fetchSponsorApplicants.mock.calls[0][0];
    expect(params.get("search")).toBe("ada");
    expect(params.get("cursor")).toBe("c1");
    expect(useSponsorApplicantsStore.getState().page).toEqual({ cursor: "c1" });
  });

  it("clears the table and sets an error on failure", async () => {
    useSponsorApplicantsStore.setState({ applicants: [makeApplicant("a1")] });
    api.fetchSponsorApplicants.mockResolvedValue({
      status: 400,
      error: "bad filter",
    });

    await useSponsorApplicantsStore.getState().fetchApplicants();

    const state = useSponsorApplicantsStore.getState();
    expect(state.applicants).toEqual([]);
    expect(state.error).toBe("bad filter");
  });

  it("ignores an aborted response", async () => {
    const controller = new AbortController();
    api.fetchSponsorApplicants.mockImplementation(async () => {
      controller.abort();
      return {
        status: 200,
        data: { applicants: [makeApplicant("a1")], has_more: false },
      };
    });

    await useSponsorApplicantsStore
      .getState()
      .fetchApplicants(undefined, undefined, controller.signal);

    expect(useSponsorApplicantsStore.getState().applicants).toEqual([]);
    expect(useSponsorApplicantsStore.getState().loading).toBe(false);
  });

  it("drops a response a newer fetch has overtaken", async () => {
    let resolveFirst: (value: unknown) => void = () => {};
    api.fetchSponsorApplicants
      .mockImplementationOnce(
        () => new Promise((resolve) => (resolveFirst = resolve)),
      )
      .mockResolvedValueOnce({
        status: 200,
        data: { applicants: [makeApplicant("new")], has_more: false },
      });

    const first = useSponsorApplicantsStore.getState().fetchApplicants();
    await useSponsorApplicantsStore
      .getState()
      .fetchApplicants({ search: "new" });
    resolveFirst({
      status: 200,
      data: { applicants: [makeApplicant("old")], has_more: false },
    });
    await first;

    expect(
      useSponsorApplicantsStore.getState().applicants.map((a) => a.id),
    ).toEqual(["new"]);
  });
});

describe("fetchConfig", () => {
  it("stores the config", async () => {
    api.fetchSponsorConfig.mockResolvedValue({
      status: 200,
      data: {
        sponsor_name: "Acme",
        sponsor_id: "sp-1",
        sponsor_tier: "Gold",
        expires_at: null,
        consent_configured: true,
        fields: [],
        priority_deadline: null,
        interest_configured: false,
        onsite_interviews: false,
        zip_part_size: 200,
      },
    });

    await useSponsorApplicantsStore.getState().fetchConfig();

    expect(useSponsorApplicantsStore.getState().config?.sponsor_name).toBe(
      "Acme",
    );
  });
});

describe("fetchStats", () => {
  it("stores the counts", async () => {
    api.fetchSponsorStats.mockResolvedValue({
      status: 200,
      data: { total: 310, with_resume: 287, starred: 24, viewed: 130 },
    });

    await useSponsorApplicantsStore.getState().fetchStats();

    expect(useSponsorApplicantsStore.getState().stats?.viewed).toBe(130);
    expect(useSponsorApplicantsStore.getState().statsLoading).toBe(false);
  });

  it("moves the team counts with a toggle and puts them back on failure", async () => {
    useSponsorApplicantsStore.setState({
      applicants: [makeApplicant("a")],
      stats: { total: 10, with_resume: 8, starred: 2, viewed: 5 },
    });
    api.setSponsorViewed.mockResolvedValue({
      status: 200,
      data: { viewed: true },
    });
    api.setSponsorStar.mockResolvedValue({ status: 500, error: "boom" });

    await useSponsorApplicantsStore.getState().toggleViewed("a", true);
    expect(useSponsorApplicantsStore.getState().stats?.viewed).toBe(6);

    await useSponsorApplicantsStore.getState().toggleStar("a", true);
    expect(useSponsorApplicantsStore.getState().stats?.starred).toBe(2);
  });
});

describe("toggleStar", () => {
  it("stars at once and keeps it when the save works", async () => {
    api.setSponsorStar.mockResolvedValue({
      status: 200,
      data: { starred: true },
    });
    useSponsorApplicantsStore.setState({ applicants: [makeApplicant("a")] });

    await useSponsorApplicantsStore.getState().toggleStar("a", true);

    expect(api.setSponsorStar).toHaveBeenCalledWith("a", true);
    expect(useSponsorApplicantsStore.getState().applicants[0].starred).toBe(
      true,
    );
  });

  it("rolls back when the save fails", async () => {
    api.setSponsorStar.mockResolvedValue({ status: 500, error: "boom" });
    useSponsorApplicantsStore.setState({ applicants: [makeApplicant("a")] });

    await useSponsorApplicantsStore.getState().toggleStar("a", true);

    expect(useSponsorApplicantsStore.getState().applicants[0].starred).toBe(
      false,
    );
  });
});

describe("toggleViewed", () => {
  it("marks viewed at once and keeps it when the save works", async () => {
    api.setSponsorViewed.mockResolvedValue({
      status: 200,
      data: { viewed: true },
    });
    useSponsorApplicantsStore.setState({ applicants: [makeApplicant("a")] });

    await useSponsorApplicantsStore.getState().toggleViewed("a", true);

    expect(api.setSponsorViewed).toHaveBeenCalledWith("a", true);
    expect(useSponsorApplicantsStore.getState().applicants[0].viewed).toBe(
      true,
    );
  });

  it("rolls back when the save fails", async () => {
    api.setSponsorViewed.mockResolvedValue({ status: 500, error: "boom" });
    useSponsorApplicantsStore.setState({ applicants: [makeApplicant("a")] });

    await useSponsorApplicantsStore.getState().toggleViewed("a", true);

    expect(useSponsorApplicantsStore.getState().applicants[0].viewed).toBe(
      false,
    );
  });

  it("sends the viewed filter with the list query", async () => {
    api.fetchSponsorApplicants.mockResolvedValue({
      status: 200,
      data: { applicants: [], has_more: false },
    });

    await useSponsorApplicantsStore
      .getState()
      .fetchApplicants({ viewed: false });

    const params: URLSearchParams = api.fetchSponsorApplicants.mock.calls[0][0];
    expect(params.get("viewed")).toBe("false");
  });
});
