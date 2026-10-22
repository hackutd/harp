import { describe, expect, it } from "vitest";

import type { ScheduleTag } from "@/types";

import {
  FALLBACK_TAG_COLOR,
  findScheduleTag,
  TAG_PALETTE,
  tagColor,
} from "./schedule-colors";

function tag(name: string, color: string): ScheduleTag {
  return {
    id: name,
    name,
    color,
    display_order: 0,
    created_at: "",
    updated_at: "",
  };
}

const tags = [tag("Food", "green"), tag("Hacking", "mint")];

describe("findScheduleTag", () => {
  it("matches names regardless of case", () => {
    expect(findScheduleTag(["hacking"], tags)?.name).toBe("Hacking");
  });

  it("uses the first of an event's tags that is defined", () => {
    expect(findScheduleTag(["Unknown", "Food", "Hacking"], tags)?.name).toBe(
      "Food",
    );
  });
});

describe("tagColor", () => {
  it("returns the tag's palette color", () => {
    expect(tagColor(["Food"], tags)).toBe(TAG_PALETTE.green);
  });

  it("falls back to gray for undefined tags or unknown color keys", () => {
    expect(tagColor(["Unknown"], tags)).toBe(FALLBACK_TAG_COLOR);
    expect(tagColor(["Odd"], [tag("Odd", "chartreuse")])).toBe(
      FALLBACK_TAG_COLOR,
    );
  });
});
