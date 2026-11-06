import { beforeEach, describe, expect, it, vi } from "vitest";

import { useDirectoryStore } from "./store";
import type { DirectoryMember, DirectoryQuery } from "./types";

vi.mock("./api", () => ({
  fetchDirectory: vi.fn(),
  fetchDirectoryMember: vi.fn(),
  fetchDirectoryStatus: vi.fn(),
}));

function member(user_id: string): DirectoryMember {
  return {
    user_id,
    first_name: user_id,
    role: "hacker",
    company: null,
    team_name: null,
    team_id: null,
    display_name: user_id,
    pronouns: null,
    title: null,
    icebreaker_question: null,
    icebreaker_answer: null,
    skills: [],
    interests: [],
    pace: null,
    teammates_wanted: null,
    contacts: [],
    discord: null,
    hidden: false,
    connection: {
      id: `c-${user_id}`,
      status: "pending",
      outgoing: true,
      note: null,
      created_at: "2026-10-01T00:00:00Z",
    },
    photo_url: null,
    photo_thumb_url: null,
    hidden_by_self: false,
  };
}

function loadPage(tab: DirectoryQuery["tab"]) {
  useDirectoryStore.setState({
    lastQuery: {
      offset: 0,
      limit: 40,
      seed: "s",
      query: "",
      interests: [],
      paces: [],
      teammates: [],
      roles: [],
      companies: [],
      tab,
    },
    page: {
      members: [member("ana"), member("bo")],
      total: 2,
      page_size: 40,
      listed: 3,
      companies: [],
      me: null,
    },
  });
}

beforeEach(() => {
  useDirectoryStore.setState(useDirectoryStore.getInitialState(), true);
});

describe("dropConnection", () => {
  it.each(["requests", "connections"] as const)(
    "takes them off the %s tab at once, keeping their card to close",
    (tab) => {
      loadPage(tab);
      useDirectoryStore.getState().dropConnection("bo");

      const s = useDirectoryStore.getState();
      expect(s.page?.members.map((m) => m.user_id)).toEqual(["ana"]);
      expect(s.page?.total).toBe(1);
      expect(s.opened?.user_id).toBe("bo");
      expect(s.opened?.connection).toBeNull();
    },
  );

  it("keeps them listed, unlinked, everywhere else", () => {
    loadPage("all");
    useDirectoryStore.getState().dropConnection("bo");

    const s = useDirectoryStore.getState();
    expect(s.page?.members.map((m) => m.user_id)).toEqual(["ana", "bo"]);
    expect(s.page?.members[1].connection).toBeNull();
    expect(s.opened).toBeNull();
  });
});
