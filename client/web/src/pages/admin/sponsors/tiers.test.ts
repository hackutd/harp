import { describe, expect, it } from "vitest";

import { onsiteWarning, tierOptions } from "./tiers";
import type { Sponsor } from "./types";

const withTier = (tier: string) => ({ tier }) as Sponsor;

describe("tierOptions", () => {
  it("keeps the saved order and appends unlisted tiers once", () => {
    expect(
      tierOptions(
        ["Gold", "Also Thanking"],
        [
          withTier("Food Partners"),
          withTier(" Gold "),
          withTier("Food Partners"),
        ],
      ),
    ).toEqual(["Gold", "Also Thanking", "Food Partners"]);
  });
});

describe("onsiteWarning", () => {
  it("warns when sponsors lose or gain on-site interviews", () => {
    expect(onsiteWarning("Platinum", "Diamond")).toMatch(/lose them/);
    expect(onsiteWarning("Gold", "title")).toMatch(/automatically/);
  });

  it("stays quiet when interviews don't change", () => {
    expect(onsiteWarning("Title", "TITLE")).toBeNull();
    expect(onsiteWarning("Gold", "Partners")).toBeNull();
  });
});
