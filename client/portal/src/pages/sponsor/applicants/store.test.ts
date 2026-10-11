import { beforeEach, describe, expect, it, vi } from "vitest";

import { useSponsorApplicantsStore } from "./store";
import type { SponsorApplicant } from "./types";

const api = vi.hoisted(() => ({
  fetchSponsorApplicants: vi.fn(),
  fetchSponsorConfig: vi.fn(),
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
      },
    });

    await useSponsorApplicantsStore
      .getState()
      .fetchApplicants({ checkedIn: true });

    const state = useSponsorApplicantsStore.getState();
    expect(state.applicants.map((a) => a.id)).toEqual(["a1"]);
    expect(state.nextCursor).toBe("n");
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
      query: { search: "ada", checkedIn: null, filters: {} },
    });

    await useSponsorApplicantsStore
      .getState()
      .fetchApplicants(undefined, { cursor: "c1" });

    const params: URLSearchParams = api.fetchSponsorApplicants.mock.calls[0][0];
    expect(params.get("search")).toBe("ada");
    expect(params.get("cursor")).toBe("c1");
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
        expires_at: null,
        consent_configured: true,
        fields: [],
      },
    });

    await useSponsorApplicantsStore.getState().fetchConfig();

    expect(useSponsorApplicantsStore.getState().config?.sponsor_name).toBe(
      "Acme",
    );
  });
});
