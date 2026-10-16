import { describe, expect, it } from "vitest";

import { directoryProfileSchema, type DirectoryProfileValues } from "./schema";

const valid: DirectoryProfileValues = {
  display_name: "Ana",
  pronouns: "she/her",
  icebreaker_question: "learn",
  icebreaker_answer: "Cold brew",
  skills: ["React", "Go", ""],
  interests: ["AI / ML", "My own thing"],
  pace: "locked_in",
  contacts: [{ type: "phone", label: "", value: "555-0100" }],
  teammates_wanted: 0,
};

function errorPaths(values: unknown): string[] {
  const res = directoryProfileSchema.safeParse(values);
  return res.success ? [] : res.error.issues.map((i) => i.path.join("."));
}

describe("directoryProfileSchema", () => {
  it("accepts a full profile, including custom interests", () => {
    expect(errorPaths(valid)).toEqual([]);
  });

  it("accepts a minimal one", () => {
    expect(
      errorPaths({
        ...valid,
        pronouns: "",
        icebreaker_question: "",
        icebreaker_answer: "",
        skills: [],
        interests: [],
        pace: null,
        contacts: [],
      }),
    ).toEqual([]);
  });

  it.each([
    ["blank name", { display_name: "   " }, "display_name"],
    ["four skills", { skills: ["a", "b", "c", "d"] }, "skills"],
    [
      "six interests",
      { interests: ["a", "b", "c", "d", "e", "f"] },
      "interests",
    ],
    [
      "answer without a question",
      { icebreaker_question: "" },
      "icebreaker_question",
    ],
    [
      "question without an answer",
      { icebreaker_answer: " " },
      "icebreaker_answer",
    ],
    [
      "empty contact",
      { contacts: [{ type: "phone", label: "", value: " " }] },
      "contacts.0.value",
    ],
    [
      "unnamed other contact",
      { contacts: [{ type: "other", label: "", value: "x" }] },
      "contacts.0.label",
    ],
    ["four teammates", { teammates_wanted: 4 }, "teammates_wanted"],
    [
      "github contact",
      { contacts: [{ type: "github", label: "", value: "x" }] },
      "contacts.0.type",
    ],
  ])("rejects %s", (_, override, path) => {
    expect(errorPaths({ ...valid, ...override })).toContain(path);
  });
});
