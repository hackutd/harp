import { describe, expect, it } from "vitest";

import type { DirectoryMember } from "./types";
import { memberBadge, memberInitials, memberName } from "./utils";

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

describe("memberName", () => {
  it.each([
    [member({ display_name: "Ana B" }), "Ana B", "AB"],
    [member(), "Ana", "A"],
    [member({ first_name: null }), "Hacker", "H"],
    [member({ first_name: null, role: "sponsor" }), "Sponsor", "S"],
    [member({ first_name: null, role: "organizer" }), "Organizer", "O"],
    [
      member({ first_name: null, role: "sponsor", company: "Acme" }),
      "Sponsor",
      "S",
    ],
  ])("names %#", (m, name, initials) => {
    expect(memberName(m)).toBe(name);
    expect(memberInitials(m)).toBe(initials);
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
