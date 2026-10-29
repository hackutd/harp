import { describe, expect, it } from "vitest";

import type { HardwareItem } from "@/shared/lib/hardware";

import {
  cartCount,
  describeCartChanges,
  filterItems,
  isEmail,
  parseEmails,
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
