import { describe, expect, it } from "vitest";

import type { DirectoryMember } from "./types";
import {
  filterMembers,
  incomingRequests,
  memberBadge,
  memberInitials,
  memberName,
  seededShuffle,
} from "./utils";

function member(overrides: Partial<DirectoryMember> = {}): DirectoryMember {
  return {
    user_id: "u1",
    first_name: "Ana",
    role: "hacker",
    company: null,
    display_name: null,
    pronouns: null,
    title: null,
    icebreaker_question: null,
    icebreaker_answer: null,
    skills: [],
    interests: [],
    pace: null,
    contacts: [],
    discord: null,
    hidden: false,
    connection: null,
    photo_url: null,
    hidden_by_self: false,
    teammates_wanted: null,
    ...overrides,
  };
}

const pending = (outgoing: boolean) => ({
  id: "c",
  status: "pending" as const,
  outgoing,
  note: null,
  created_at: "2026-10-01T00:00:00Z",
});

describe("memberName", () => {
  it.each([
    [member({ display_name: "Ana B" }), "Ana B", "AB"],
    [member(), "Ana", "A"],
    [member({ first_name: null }), "Hacker", "H"],
  ])("names %#", (m, name, initials) => {
    expect(memberName(m)).toBe(name);
    expect(memberInitials(m)).toBe(initials);
  });
});

describe("filterMembers", () => {
  const ana = member({
    user_id: "ana",
    skills: ["React", "Go"],
    interests: ["AI / ML"],
    pace: "locked_in",
  });
  const bo = member({
    user_id: "bo",
    first_name: "Bo",
    interests: ["Game Dev"],
    pace: "vibing",
    teammates_wanted: 2,
    connection: pending(false),
  });
  const cy = member({
    user_id: "cy",
    first_name: "Cy",
    teammates_wanted: 0,
    connection: { ...pending(true), status: "accepted" },
  });
  const sam = member({ user_id: "sam", role: "organizer" });
  const rae = member({
    user_id: "rae",
    role: "sponsor",
    company: "Acme",
    title: "Recruiter",
  });
  const all = [ana, bo, cy, sam, rae];
  const base = {
    query: "",
    interests: [],
    paces: [],
    teammates: [],
    roles: [],
    companies: [],
    tab: "all" as const,
  };

  it.each([
    ["everyone by default", base, ["ana", "bo", "cy", "sam", "rae"]],
    [
      "roles",
      { ...base, roles: ["organizer" as const, "sponsor" as const] },
      ["sam", "rae"],
    ],
    ["company", { ...base, companies: ["Acme"] }, ["rae"]],
    ["search matches company", { ...base, query: "acme" }, ["rae"]],
    ["search matches title", { ...base, query: "recruiter" }, ["rae"]],
    ["teammates wanted", { ...base, teammates: [1, 2] }, ["bo"]],
    ["not looking counts as 0", { ...base, teammates: [0] }, ["cy"]],
    ["search matches skills", { ...base, query: "react" }, ["ana"]],
    ["search matches names", { ...base, query: " BO " }, ["bo"]],
    [
      "any picked interest",
      { ...base, interests: ["Game Dev", "AI / ML"] },
      ["ana", "bo"],
    ],
    ["pace", { ...base, paces: ["vibing" as const] }, ["bo"]],
    ["requests tab", { ...base, tab: "requests" as const }, ["bo"]],
    ["connections tab", { ...base, tab: "connections" as const }, ["cy"]],
  ])("%s", (_, filters, ids) => {
    expect(filterMembers(all, filters).map((m) => m.user_id)).toEqual(ids);
  });

  it("counts only incoming requests", () => {
    expect(incomingRequests([bo, member({ connection: pending(true) })])).toBe(
      1,
    );
  });
});

describe("seededShuffle", () => {
  const items = ["a", "b", "c", "d", "e", "f"].map((user_id) => ({ user_id }));

  it("is stable for a seed and keeps every item", () => {
    const once = seededShuffle(items, "seed");
    expect(seededShuffle(items, "seed")).toEqual(once);
    expect(
      [...once].sort((x, y) => x.user_id.localeCompare(y.user_id)),
    ).toEqual(items);
  });

  it("keeps relative order when items are added", () => {
    const before = seededShuffle(items, "seed").map((i) => i.user_id);
    const after = seededShuffle([...items, { user_id: "g" }], "seed")
      .map((i) => i.user_id)
      .filter((id) => id !== "g");
    expect(after).toEqual(before);
  });

  it("changes with the seed", () => {
    expect(seededShuffle(items, "one")).not.toEqual(
      seededShuffle(items, "two"),
    );
  });
});

describe("memberBadge", () => {
  it.each([
    [member(), null],
    [member({ role: "organizer" }), "Organizer"],
    [member({ role: "sponsor", company: "Acme" }), "Sponsor · Acme"],
    [member({ role: "sponsor" }), "Sponsor"],
  ])("%#", (m, badge) => {
    expect(memberBadge(m)).toBe(badge);
  });
});
