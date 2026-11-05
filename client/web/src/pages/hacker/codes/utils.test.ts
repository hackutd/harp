import { describe, expect, it } from "vitest";

import type { CodePool } from "./api";
import { codeStanding } from "./utils";

function makePool(overrides: Partial<CodePool> = {}): CodePool {
  return {
    sponsor_id: "nvidia",
    sponsor_name: "NVIDIA",
    logo_url: "",
    per_team: true,
    needs_approval: true,
    title: "",
    description: "",
    link_url: "",
    schema: [],
    available: true,
    code: null,
    request: null,
    ...overrides,
  };
}

const request = (status: "pending" | "approved" | "rejected") => ({
  id: "r1",
  status,
  note: "",
  created_at: "",
});

describe("codeStanding", () => {
  it.each([
    ["a held code wins", makePool({ code: "NV-1", available: false }), "Yours"],
    [
      "a pending request",
      makePool({ request: request("pending") }),
      "Under review",
    ],
    ["an empty pool", makePool({ available: false }), "All claimed"],
    [
      "a rejected request",
      makePool({ request: request("rejected") }),
      "Not approved",
    ],
    ["nothing yet", makePool(), "Available"],
  ])("%s", (_, pool, label) => {
    expect(codeStanding(pool).label).toBe(label);
  });
});
