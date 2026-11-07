import { IconCpu, IconCpu2, IconPackage, IconTools } from "@tabler/icons-react";
import { describe, expect, it } from "vitest";

import {
  categoryIcon,
  formatClock,
  formatWhen,
  groupByCategory,
  type HardwareRequest,
  hardwareStage,
  hardwareStatusLine,
  lineQuantity,
  memberName,
  minutesUntil,
} from "./hardware";

function makeRequest(
  overrides: Partial<HardwareRequest> = {},
): HardwareRequest {
  return {
    id: "req-1",
    requester_id: "user-1",
    team_id: null,
    team_name: null,
    status: "pending",
    expired: false,
    responses: {},
    decided_at: null,
    pickup_by: null,
    decision_note: "",
    checked_out_at: null,
    returned_at: null,
    created_at: "2026-11-07T18:00:00Z",
    updated_at: "2026-11-07T18:00:00Z",
    members: [],
    lines: [],
    ...overrides,
  };
}

describe("hardwareStage", () => {
  it.each([
    [{ status: "pending" }, "pending"],
    [{ status: "approved" }, "held"],
    [{ status: "approved", expired: true }, "expired"],
    [{ status: "checked_out" }, "out"],
    [{ status: "returned" }, "returned"],
    [{ status: "rejected" }, "rejected"],
    [{ status: "cancelled" }, "cancelled"],
  ] as const)("%o is %s", (overrides, stage) => {
    expect(hardwareStage(makeRequest(overrides))).toBe(stage);
  });

  it("lapses a hold on the viewer's clock once pickup_by passes", () => {
    const pickup = "2026-11-07T21:00:00Z";
    const held = makeRequest({ status: "approved", pickup_by: pickup });
    const before = new Date("2026-11-07T20:59:00Z").getTime();
    const at = new Date(pickup).getTime();
    expect(hardwareStage(held, before)).toBe("held");
    expect(hardwareStage(held, at)).toBe("expired");
    expect(hardwareStage(held)).toBe("held");
  });
});

describe("categoryIcon", () => {
  it.each([
    ["Microcontrollers", IconCpu],
    ["Single-board computers", IconCpu2],
    ["Tools", IconTools],
    ["", IconPackage],
    ["Snacks", IconPackage],
  ])("%s", (category, icon) => {
    expect(categoryIcon(category)).toBe(icon);
  });
});

describe("groupByCategory", () => {
  it("keeps arrival order and puts uncategorized items last", () => {
    const items = [
      { name: "Pi", category: "Computers" },
      { name: "Bin", category: " " },
      { name: "Arduino", category: "Microcontrollers" },
      { name: "Pico", category: "Computers" },
    ];
    expect(
      groupByCategory(items).map(([c, group]) => [c, group.map((i) => i.name)]),
    ).toEqual([
      ["Computers", ["Pi", "Pico"]],
      ["Microcontrollers", ["Arduino"]],
      ["Other", ["Bin"]],
    ]);
  });
});

describe("memberName", () => {
  const member = {
    user_id: "u",
    email: "ada@test.com",
    checked_in: false,
    license_collected_at: null,
    license_returned_at: null,
  };
  it("joins first and last name", () => {
    expect(
      memberName({ ...member, first_name: "Ada", last_name: "Lovelace" }),
    ).toBe("Ada Lovelace");
  });
  it("falls back to the email", () => {
    expect(memberName({ ...member, first_name: null, last_name: null })).toBe(
      "ada@test.com",
    );
  });
});

describe("time helpers", () => {
  it("formats a pickup time in local time", () => {
    expect(formatClock("2026-11-07T20:42:00Z")).toBe("2:42 PM");
  });
  it("rounds minutes left up and never goes negative", () => {
    const now = new Date("2026-11-07T20:00:00Z").getTime();
    expect(minutesUntil("2026-11-07T20:41:10Z", now)).toBe(42);
    expect(minutesUntil("2026-11-07T19:00:00Z", now)).toBe(0);
  });
});

describe("lineQuantity", () => {
  const line = {
    item_id: "pi",
    name: "Pi",
    consumable: false,
    requires_team_licenses: false,
    requested: 3,
    approved: 2,
    checked_out: 1,
    returned: 0,
  };
  it.each([
    ["pending", 3],
    ["held", 2],
    ["expired", 2],
    ["out", 1],
    ["returned", 1],
    ["rejected", 3],
  ] as const)("%s shows %i", (stage, quantity) => {
    expect(lineQuantity(line, stage)).toBe(quantity);
  });
});

describe("formatWhen", () => {
  it("names the day for a weekend-long event", () => {
    expect(formatWhen("2026-11-07T20:42:00Z")).toBe("Sat 2:42 PM");
  });
});

describe("hardwareStatusLine", () => {
  const now = Date.parse("2026-11-07T20:00:00Z");
  it("counts down a live hold", () => {
    const req = makeRequest({
      status: "approved",
      pickup_by: "2026-11-07T20:42:00Z",
    });
    expect(hardwareStatusLine(req, now)).toBe(
      "Ready to pick up · 42 minutes left",
    );
  });
  it("names a lapsed hold, a checkout and the rest by stage", () => {
    expect(
      hardwareStatusLine(
        makeRequest({ status: "approved", pickup_by: "2026-11-07T19:00:00Z" }),
        now,
      ),
    ).toBe("Hold expired");
    expect(
      hardwareStatusLine(makeRequest({ status: "checked_out" }), now),
    ).toBe("Checked out · return after judging");
    expect(hardwareStatusLine(makeRequest(), now)).toBe("Pending");
  });
});
