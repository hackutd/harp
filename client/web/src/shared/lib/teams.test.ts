import { describe, expect, it } from "vitest";

import { isSolo, type Team } from "./teams";

const member = { user_id: "me" } as Team["members"][number];
const team = (overrides: Partial<Team> = {}): Team => ({
  id: "t",
  name: "Byte Me",
  photo_url: null,
  members: [member],
  invites: [],
  created_at: "",
  ...overrides,
});

describe("isSolo", () => {
  it("is true with no team or a team of one", () => {
    expect(isSolo(null)).toBe(true);
    expect(isSolo(team())).toBe(true);
  });

  it("is false once someone joins or is invited", () => {
    expect(isSolo(team({ members: [member, member] }))).toBe(false);
    expect(isSolo(team({ invites: [{} as Team["invites"][number]] }))).toBe(
      false,
    );
  });
});
