import { describe, expect, it } from "vitest";

import type {
  HardwareItem,
  HardwareRequest,
  HardwareRequestLine,
} from "@/shared/lib/hardware";

import {
  availableFor,
  committed,
  defaultApproval,
  defaultCheckout,
  formatAnswer,
  outstanding,
  summarizeInventory,
} from "./utils";

function makeItem(overrides: Partial<HardwareItem> = {}): HardwareItem {
  return {
    id: "pi",
    name: "Raspberry Pi 5",
    category: "Computers",
    description: "",
    part_number: "",
    quantity: 5,
    consumable: false,
    requires_team_licenses: false,
    hidden: false,
    held: 0,
    out: 0,
    given: 0,
    missing: 0,
    available: 5,
    photo_url: "",
    created_at: "",
    updated_at: "",
    ...overrides,
  };
}

function makeLine(
  overrides: Partial<HardwareRequestLine> = {},
): HardwareRequestLine {
  return {
    item_id: "pi",
    name: "Raspberry Pi 5",
    consumable: false,
    requires_team_licenses: false,
    requested: 2,
    approved: 0,
    checked_out: 0,
    returned: 0,
    ...overrides,
  };
}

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
    created_at: "",
    updated_at: "",
    members: [],
    lines: [makeLine()],
    ...overrides,
  };
}

describe("availableFor", () => {
  const item = makeItem({ available: 1, held: 2 });

  it("counts a live hold's own units as available to it", () => {
    const held = makeRequest({
      status: "approved",
      lines: [makeLine({ approved: 2 })],
    });
    expect(availableFor(item, held)).toBe(3);
  });

  it("doesn't once the hold has lapsed", () => {
    const lapsed = makeRequest({
      status: "approved",
      expired: true,
      lines: [makeLine({ approved: 2 })],
    });
    expect(availableFor(item, lapsed)).toBe(1);
  });

  it("is zero for an unknown item", () => {
    expect(availableFor(undefined, makeRequest())).toBe(0);
  });
});

describe("defaultApproval", () => {
  it("starts from the ask, capped by stock", () => {
    const req = makeRequest({
      lines: [
        makeLine({ requested: 3 }),
        makeLine({ item_id: "wire", requested: 1 }),
      ],
    });
    const items = [makeItem({ available: 2 }), makeItem({ id: "wire" })];
    expect(defaultApproval(req, items)).toEqual({ pi: 2, wire: 1 });
  });

  it("starts a re-approval from the current hold", () => {
    const req = makeRequest({
      status: "approved",
      expired: true,
      lines: [makeLine({ requested: 3, approved: 1 })],
    });
    expect(defaultApproval(req, [makeItem()])).toEqual({ pi: 1 });
  });
});

describe("defaultCheckout", () => {
  it("takes the approved lines", () => {
    const req = makeRequest({
      lines: [
        makeLine({ approved: 1 }),
        makeLine({ item_id: "x", approved: 0 }),
      ],
    });
    expect(defaultCheckout(req)).toEqual({ pi: 1 });
  });
});

describe("outstanding", () => {
  it.each([
    [makeLine({ checked_out: 3, returned: 1 }), 2],
    [makeLine({ checked_out: 3, returned: 1, consumable: true }), 0],
  ])("%o", (line, n) => {
    expect(outstanding(line)).toBe(n);
  });
});

describe("inventory", () => {
  it("sums the summary tiles", () => {
    expect(
      summarizeInventory([
        makeItem({ held: 1, out: 1, available: 3 }),
        makeItem({ quantity: 2, available: 2 }),
      ]),
    ).toEqual({ items: 2, units: 7, available: 5, held: 1, out: 1 });
  });

  it("counts every committed unit", () => {
    expect(committed(makeItem({ held: 1, out: 2, given: 3, missing: 1 }))).toBe(
      7,
    );
  });
});

describe("formatAnswer", () => {
  it.each([
    [true, "Yes"],
    [false, "No"],
    [["a", "b"], "a, b"],
    ["", "—"],
    [undefined, "—"],
    ["robot", "robot"],
  ])("%j", (value, text) => {
    expect(formatAnswer(value)).toBe(text);
  });
});
