import { describe, expect, it } from "vitest";

import type { ApplicationSchemaField, FieldType } from "@/types";

import {
  buildSponsorParams,
  defaultQuery,
  describeFilters,
  EMPTY_QUERY,
  filterCount,
  isDefaultQuery,
  makeFieldFilter,
  selectionParams,
} from "./filters";
import type { SponsorConfig } from "./types";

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
        booth: true,
        priority: true,
        interest: true,
        status: "accepted",
        filters: { major: { field: "major", op: "contains", values: ["cs"] } },
      },
      { cursor: "abc", direction: "backward" },
    );
    expect(params.get("search")).toBe("ada");
    expect(params.get("checked_in")).toBe("false");
    expect(params.get("starred")).toBe("true");
    expect(params.get("viewed")).toBe("false");
    expect(params.get("booth")).toBe("true");
    expect(params.get("priority")).toBe("true");
    expect(params.get("interest")).toBe("true");
    expect(params.get("status")).toBe("accepted");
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

describe("describeFilters", () => {
  const fields = [
    { id: "major", label: "Major", type: "text" },
    { id: "level", label: "Level", type: "select" },
    { id: "hackathons", label: "Hackathons", type: "number" },
    { id: "veteran", label: "Veteran", type: "checkbox" },
  ] as ApplicationSchemaField[];

  it("is empty for the empty query", () => {
    expect(describeFilters(EMPTY_QUERY, fields, false)).toEqual([]);
  });

  it("names every active filter with its values", () => {
    expect(
      describeFilters(
        {
          ...EMPTY_QUERY,
          search: "ada",
          status: "accepted",
          priority: true,
          interest: true,
          checkedIn: false,
          starred: true,
          booth: true,
          filters: {
            major: { field: "major", op: "contains", values: ["comp"] },
            level: { field: "level", op: "in", values: ["Junior", "Senior"] },
            hackathons: { field: "hackathons", op: "range", min: 2 },
            veteran: { field: "veteran", op: "checked", values: ["false"] },
          },
        },
        fields,
        false,
      ),
    ).toEqual([
      "Accepted",
      "Priority",
      "On-site interviews interest",
      "Not checked in",
      "Starred",
      "Booth visitors",
      'Major contains "comp"',
      "Level: Junior, Senior",
      "Hackathons: ≥ 2",
      "Veteran: No",
    ]);
  });

  it("leaves out the Starred tab's own narrowing", () => {
    expect(
      describeFilters({ ...EMPTY_QUERY, starred: true }, fields, true),
    ).toEqual([]);
  });
});

describe("defaultQuery", () => {
  const config = (overrides: Partial<SponsorConfig>) =>
    ({
      priority_deadline: null,
      interest_configured: false,
      onsite_interviews: false,
      ...overrides,
    }) as SponsorConfig;

  it("opens on accepted applicants", () => {
    expect(defaultQuery(config({}), false)).toEqual({
      ...EMPTY_QUERY,
      status: "accepted",
    });
  });

  it("adds Priority and Interest once a deadline is set", () => {
    const full = config({
      priority_deadline: "2026-10-01T05:00:00Z",
      interest_configured: true,
      onsite_interviews: true,
    });
    expect(defaultQuery(full, true)).toMatchObject({
      starred: true,
      priority: true,
      interest: true,
    });
    // Without on-site interviews Interest stays off: the API refuses it.
    expect(
      defaultQuery({ ...full, onsite_interviews: false }, false).interest,
    ).toBe(false);
  });
});

describe("isDefaultQuery", () => {
  const defaults = defaultQuery(null, false);

  it("holds for the defaults", () => {
    expect(isDefaultQuery(defaults, defaults)).toBe(true);
  });

  it("breaks on any change", () => {
    expect(isDefaultQuery({ ...defaults, status: null }, defaults)).toBe(false);
    expect(isDefaultQuery({ ...defaults, booth: true }, defaults)).toBe(false);
    expect(isDefaultQuery({ ...defaults, search: "ada" }, defaults)).toBe(
      false,
    );
    expect(
      isDefaultQuery(
        {
          ...defaults,
          filters: { major: { field: "major", op: "contains", values: ["x"] } },
        },
        defaults,
      ),
    ).toBe(false);
  });
});
