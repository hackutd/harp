import { describe, expect, it } from "vitest";

import type { ApplicationSchemaField, FieldType } from "@/types";

import {
  buildSponsorParams,
  EMPTY_QUERY,
  filterCount,
  makeFieldFilter,
  selectionParams,
} from "./filters";

function field(type: FieldType, id = "f"): ApplicationSchemaField {
  return {
    id,
    type,
    label: "Field",
    required: false,
    section: "s",
    section_order: 0,
    display_order: 0,
  };
}

describe("makeFieldFilter", () => {
  it.each([
    [
      "select",
      { values: ["Junior", "Senior"] },
      { op: "in", values: ["Junior", "Senior"] },
    ],
    ["multi_select", { values: ["Go"] }, { op: "any", values: ["Go"] }],
    ["text", { values: ["  comp  "] }, { op: "contains", values: ["comp"] }],
    ["textarea", { values: ["rust"] }, { op: "contains", values: ["rust"] }],
    ["phone", { values: ["214"] }, { op: "contains", values: ["214"] }],
    ["checkbox", { values: ["true"] }, { op: "checked", values: ["true"] }],
    ["number", { min: 2, max: null }, { op: "range", min: 2 }],
    ["number", { min: null, max: 0 }, { op: "range", max: 0 }],
    ["number", { min: 1, max: 5 }, { op: "range", min: 1, max: 5 }],
  ] as const)("%s %j", (type, input, expected) => {
    expect(makeFieldFilter(field(type), input)).toEqual({
      field: "f",
      ...expected,
    });
  });

  it.each([
    ["select with nothing picked", "select", { values: [] }],
    ["blank text", "text", { values: ["   "] }],
    ["range without bounds", "number", { min: null, max: null }],
  ] as const)("returns null for %s", (_, type, input) => {
    expect(makeFieldFilter(field(type), input)).toBeNull();
  });
});

describe("filterCount", () => {
  it("counts values, and a range as one", () => {
    expect(filterCount(undefined)).toBe(0);
    expect(filterCount({ field: "f", op: "in", values: ["a", "b"] })).toBe(2);
    expect(filterCount({ field: "f", op: "range", min: 1 })).toBe(1);
  });
});

describe("buildSponsorParams", () => {
  it("is empty for the empty query", () => {
    expect(buildSponsorParams(EMPTY_QUERY).toString()).toBe("");
  });

  it("sends search, check-in, filters and the page", () => {
    const params = buildSponsorParams(
      {
        search: " ada ",
        checkedIn: false,
        starred: true,
        viewed: false,
        priority: true,
        interest: true,
        filters: { major: { field: "major", op: "contains", values: ["cs"] } },
      },
      { cursor: "abc", direction: "backward" },
    );
    expect(params.get("search")).toBe("ada");
    expect(params.get("checked_in")).toBe("false");
    expect(params.get("starred")).toBe("true");
    expect(params.get("viewed")).toBe("false");
    expect(params.get("priority")).toBe("true");
    expect(params.get("interest")).toBe("true");
    expect(JSON.parse(params.get("filters") ?? "")).toEqual([
      { field: "major", op: "contains", values: ["cs"] },
    ]);
    expect(params.get("cursor")).toBe("abc");
    expect(params.get("direction")).toBe("backward");
  });

  it("selection params send only the ticked ids", () => {
    expect(selectionParams(new Set(["a", "b"])).toString()).toBe("ids=a%2Cb");
  });

  it("skips a one-letter search", () => {
    expect(
      buildSponsorParams({ ...EMPTY_QUERY, search: "a" }).has("search"),
    ).toBe(false);
  });
});
