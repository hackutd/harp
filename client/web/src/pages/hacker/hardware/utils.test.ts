import { describe, expect, it } from "vitest";

import type { HardwareItem, HardwareRequest } from "@/shared/lib/hardware";
import { makePrintJob } from "@/shared/lib/prints.fixtures";

import {
  activeEntries,
  cartCount,
  describeCartChanges,
  entryId,
  entryPhase,
  filterItems,
  isEmail,
  isOpenRequest,
  lastTeam,
  matchesEntry,
  parseEmails,
  pastEntries,
  pruneCart,
  setCartQuantity,
  stockLevel,
} from "./utils";

function makeItem(overrides: Partial<HardwareItem> = {}): HardwareItem {
  return {
    id: "pi",
    name: "Raspberry Pi 5",
    category: "Single-board computers",
    description: "4GB, for CV and local servers",
    part_number: "SC1111",
    quantity: 5,
    consumable: false,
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

describe("filterItems", () => {
  const items = [
    makeItem(),
    makeItem({
      id: "uno",
      name: "Arduino Uno R4",
      category: "Microcontrollers",
      description: "WiFi",
      part_number: "",
    }),
  ];

  it.each([
    ["", [], ["pi", "uno"]],
    ["arduino", [], ["uno"]],
    ["sc1111", [], ["pi"]],
    ["computers", [], ["pi"]],
    ["", ["Microcontrollers"], ["uno"]],
    ["", ["Microcontrollers", "Single-board computers"], ["pi", "uno"]],
    ["pi", ["Microcontrollers"], []],
  ])("query %j in %j", (query, categories, ids) => {
    expect(filterItems(items, query, categories).map((i) => i.id)).toEqual(ids);
  });
});

describe("stockLevel", () => {
  it.each([
    [0, "out"],
    [1, "low"],
    [2, "low"],
    [3, "ok"],
  ] as const)("%i available is %s", (available, level) => {
    expect(stockLevel(makeItem({ available }))).toBe(level);
  });
});

describe("cart", () => {
  const pi = makeItem({ available: 2 });

  it("clamps to what's available and drops zero lines", () => {
    let cart = setCartQuantity({}, pi, 5);
    expect(cart).toEqual({ pi: 2 });
    cart = setCartQuantity(cart, pi, 0);
    expect(cart).toEqual({});
  });

  it("counts every unit", () => {
    expect(cartCount({ a: 2, b: 3 })).toBe(5);
  });

  it("prunes items that ran out or shrank", () => {
    const items = [
      makeItem({ available: 1 }),
      makeItem({ id: "gone", available: 0 }),
    ];
    expect(pruneCart({ pi: 3, gone: 1, deleted: 1 }, items)).toEqual({ pi: 1 });
  });

  it("describes what a refresh took out of the cart", () => {
    const items = [
      makeItem({ available: 1 }),
      makeItem({ id: "gone", name: "Jumper wires", available: 0 }),
    ];
    const before = { pi: 3, gone: 1, deleted: 2 };
    expect(describeCartChanges(before, pruneCart(before, items), items)).toBe(
      "Jumper wires, An item are out of stock and left your cart. Your cart was trimmed: Raspberry Pi 5 (only 1 left).",
    );
    expect(describeCartChanges({ pi: 1 }, { pi: 1 }, items)).toBeNull();
    expect(describeCartChanges({}, {}, items)).toBeNull();
  });
});

describe("emails", () => {
  it("splits pasted lists and dedupes", () => {
    expect(parseEmails("A@x.com, b@x.com\nb@x.com  c@x.com;")).toEqual([
      "a@x.com",
      "b@x.com",
      "c@x.com",
    ]);
  });

  it.each([
    ["ada@utdallas.edu", true],
    ["ada@", false],
    ["ada utdallas.edu", false],
  ])("%s is an email: %s", (text, valid) => {
    expect(isEmail(text)).toBe(valid);
  });
});

function makeRequest(
  overrides: Partial<HardwareRequest> = {},
): HardwareRequest {
  return {
    id: "req-1",
    requester_id: "u1",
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

function member(email: string) {
  return {
    user_id: email,
    email,
    first_name: null,
    last_name: null,
    checked_in: true,
  };
}

describe("isOpenRequest", () => {
  it.each([
    ["pending", true],
    ["approved", true],
    ["checked_out", false],
    ["returned", false],
    ["rejected", false],
    ["cancelled", false],
  ] as const)("%s counts toward the cap: %s", (status, open) => {
    expect(isOpenRequest(makeRequest({ status }))).toBe(open);
  });

  it("counts a lapsed hold, like the server", () => {
    expect(
      isOpenRequest(makeRequest({ status: "approved", expired: true })),
    ).toBe(true);
  });
});

describe("desk entries", () => {
  const now = Date.parse("2026-11-07T20:00:00Z");
  const requests = [
    makeRequest({ id: "pending", created_at: "2026-11-07T19:30:00Z" }),
    makeRequest({
      id: "held",
      status: "approved",
      pickup_by: "2026-11-07T20:30:00Z",
      created_at: "2026-11-07T18:00:00Z",
    }),
    makeRequest({
      id: "lapsed",
      status: "approved",
      pickup_by: "2026-11-07T19:00:00Z",
      created_at: "2026-11-07T17:00:00Z",
    }),
    makeRequest({
      id: "returned",
      status: "returned",
      created_at: "2026-11-07T16:00:00Z",
    }),
  ];
  const jobs = [
    makePrintJob({
      id: "queued",
      status: "queued",
      created_at: "2026-11-07T19:45:00.5Z",
    }),
    makePrintJob({
      id: "ready",
      status: "ready",
      created_at: "2026-11-07T17:30:00Z",
    }),
    makePrintJob({
      id: "fix",
      status: "changes_requested",
      created_at: "2026-11-07T17:15:00Z",
    }),
    makePrintJob({
      id: "picked",
      status: "picked_up",
      created_at: "2026-11-07T19:59:00Z",
    }),
  ];

  it("puts what's waiting on the team first, then the newest", () => {
    expect(activeEntries(requests, jobs, now).map(entryId)).toEqual([
      "held",
      "ready",
      "fix",
      "lapsed",
      "queued",
      "pending",
    ]);
  });

  it("lists finished ones newest first", () => {
    expect(pastEntries(requests, jobs).map(entryId)).toEqual([
      "picked",
      "returned",
    ]);
  });
});

describe("lastTeam", () => {
  it("takes the newest request or print's team, without you", () => {
    const requests = [
      makeRequest({
        created_at: "2026-11-07T18:00:00Z",
        members: [member("me@test.com"), member("old@test.com")],
      }),
    ];
    const jobs = [
      makePrintJob({
        created_at: "2026-11-07T19:00:00Z",
        members: [
          member("Me@Test.com"),
          member("bo@test.com"),
          member("cy@test.com"),
        ],
      }),
    ];
    expect(lastTeam(requests, jobs, "me@test.com")).toEqual([
      "bo@test.com",
      "cy@test.com",
    ]);
  });

  it("is empty before the first request", () => {
    expect(lastTeam([], [], "me@test.com")).toEqual([]);
  });
});

describe("entryPhase and matchesEntry", () => {
  const now = Date.parse("2026-11-07T20:00:00Z");
  const held = {
    kind: "hardware" as const,
    request: makeRequest({
      status: "approved",
      pickup_by: "2026-11-07T20:30:00Z",
      members: [member("ada@test.com")],
      lines: [
        {
          item_id: "pi",
          name: "Raspberry Pi 5",
          consumable: false,
          requested: 1,
          approved: 1,
          checked_out: 0,
          returned: 0,
        },
      ],
    }),
  };
  const queued = {
    kind: "print" as const,
    job: makePrintJob({ status: "queued", file_name: "bracket.stl" }),
  };
  const done = {
    kind: "print" as const,
    job: makePrintJob({ status: "picked_up" }),
  };

  it("groups by what's waiting on the team", () => {
    expect(entryPhase(held, now)).toBe("action");
    expect(entryPhase(queued, now)).toBe("active");
    expect(entryPhase(done, now)).toBe("done");
  });

  it("searches items, files, teammates and status", () => {
    expect(matchesEntry(held, "pi 5", now)).toBe(true);
    expect(matchesEntry(held, "ADA@", now)).toBe(true);
    expect(matchesEntry(held, "ready to pick", now)).toBe(true);
    expect(matchesEntry(queued, "bracket", now)).toBe(true);
    expect(matchesEntry(queued, "raspberry", now)).toBe(false);
    expect(matchesEntry(queued, "  ", now)).toBe(true);
  });
});
