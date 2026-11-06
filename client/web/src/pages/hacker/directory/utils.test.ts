import { describe, expect, it } from "vitest";

import type { DirectoryMember } from "./types";
import {
  directoryWindow,
  memberBadge,
  memberInitials,
  memberName,
} from "./utils";

function member(overrides: Partial<DirectoryMember> = {}): DirectoryMember {
  return {
    user_id: "u1",
    first_name: "Ana",
    role: "hacker",
    company: null,
    team_name: null,
    team_id: null,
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
    photo_thumb_url: null,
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

describe("directoryWindow", () => {
  it.each([
    [0, false, { offset: 0, limit: 25 }],
    [2, false, { offset: 50, limit: 25 }],
    [0, true, { offset: 0, limit: 24 }],
    [1, true, { offset: 24, limit: 25 }],
    [2, true, { offset: 49, limit: 25 }],
  ])("page %i with your card %s", (page, withMe, expected) => {
    expect(directoryWindow(page, 25, withMe)).toEqual(expected);
  });
});
