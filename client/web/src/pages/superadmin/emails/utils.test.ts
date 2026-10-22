import { describe, expect, it } from "vitest";

import type { EmailTemplate, EmailTemplateSummary } from "./types";
import {
  aiPromptFor,
  audienceFromForm,
  describeAudience,
  draftFrom,
  EMPTY_AUDIENCE_FORM,
  groupTemplates,
  isDirty,
  isSendable,
  parseEmailList,
  variablesFor,
} from "./utils";

function makeTemplate(overrides: Partial<EmailTemplate> = {}): EmailTemplate {
  return {
    key: "decision_accepted",
    name: "Accepted",
    subject: "Welcome to {{.HackathonName}}",
    html: "<p>Hi {{.Name}}</p>",
    from_name: "",
    reply_to: "",
    attach_qr: false,
    attachments: [],
    created_at: "2026-10-01T15:00:00Z",
    updated_at: "2026-10-01T15:00:00Z",
    ...overrides,
  };
}

function makeSummary(
  key: string,
  kind: EmailTemplateSummary["kind"],
): EmailTemplateSummary {
  return {
    key,
    name: key,
    kind,
    description: "",
    customized: false,
    updated_at: null,
  };
}

describe("isDirty", () => {
  const saved = makeTemplate();

  it("is clean for an untouched draft", () => {
    expect(isDirty(draftFrom(saved, saved.name), saved)).toBe(false);
  });

  it.each([
    ["name", { name: "Renamed" }],
    ["subject", { subject: "Hi" }],
    ["html", { html: "<p>changed</p>" }],
    ["from name", { from_name: "Team" }],
    ["reply-to", { reply_to: "hi@example.com" }],
    ["QR attachment", { attach_qr: true }],
    ["attachments", { attachments: [{ id: "a1", filename: "Travel.pdf" }] }],
  ])("is dirty after changing the %s", (_, patch) => {
    expect(isDirty({ ...draftFrom(saved, saved.name), ...patch }, saved)).toBe(
      true,
    );
  });
});

describe("groupTemplates", () => {
  it("keeps every section, in order, even when empty", () => {
    const groups = groupTemplates([
      makeSummary("qr_email", "automatic"),
      makeSummary("decision_accepted", "decision"),
      makeSummary("magic_link", "automatic"),
    ]);

    expect(groups.map((g) => g.kind)).toEqual([
      "decision",
      "automatic",
      "campaign",
    ]);
    expect(groups[1].templates.map((t) => t.key)).toEqual([
      "qr_email",
      "magic_link",
    ]);
    expect(groups[2].templates).toEqual([]);
  });
});

describe("variablesFor", () => {
  it.each([
    ["magic_link", "{{.MagicLink}}", true],
    ["walk_in_queued", "{{.Position}}", true],
    ["decision_accepted", "{{.MagicLink}}", false],
    ["a-campaign", "{{.Position}}", false],
  ])("for %s includes %s: %s", (key, text, included) => {
    const texts = variablesFor(key).map((v) => v.text);
    expect(texts.includes(text)).toBe(included);
    expect(texts).toContain("{{.HackathonName}}");
  });
});

describe("parseEmailList", () => {
  it.each([
    ["a@x.com, b@x.com", ["a@x.com", "b@x.com"]],
    [
      "a@x.com\nb@x.com;c@x.com  d@x.com",
      ["a@x.com", "b@x.com", "c@x.com", "d@x.com"],
    ],
    ["A@x.com a@x.com", ["a@x.com"]],
    [" , ; \n", []],
  ])("parses %j", (text, want) => {
    expect(parseEmailList(text)).toEqual(want);
  });
});

describe("audienceFromForm", () => {
  it("sends only the filters that are set", () => {
    expect(audienceFromForm(EMPTY_AUDIENCE_FORM)).toEqual({ mode: "filter" });
    expect(
      audienceFromForm({
        ...EMPTY_AUDIENCE_FORM,
        roles: ["hacker"],
        rsvp: ["confirmed"],
        checked_in: "no",
        walk_in: "yes",
      }),
    ).toEqual({
      mode: "filter",
      roles: ["hacker"],
      rsvp: ["confirmed"],
      checked_in: false,
      walk_in: true,
    });
  });

  it("ignores filters in list mode", () => {
    expect(
      audienceFromForm({
        ...EMPTY_AUDIENCE_FORM,
        mode: "list",
        roles: ["admin"],
        emailsText: "a@x.com",
      }),
    ).toEqual({ mode: "list", emails: ["a@x.com"] });
  });

  it("is null for an empty pasted list", () => {
    expect(
      audienceFromForm({
        ...EMPTY_AUDIENCE_FORM,
        mode: "list",
        emailsText: " ",
      }),
    ).toBeNull();
  });
});

describe("describeAudience", () => {
  it.each([
    [{ mode: "filter" as const }, "Everyone"],
    [
      { mode: "list" as const, emails: ["a@x.com"] },
      "Pasted list of 1 address",
    ],
    [
      {
        mode: "filter" as const,
        roles: ["hacker" as const],
        statuses: ["accepted" as const, "submitted" as const],
        checked_in: false,
      },
      "Hackers, Accepted or Under review, not checked in",
    ],
  ])("describes %j", (audience, want) => {
    expect(describeAudience(audience)).toBe(want);
  });
});

describe("aiPromptFor", () => {
  it("lists this template's variables and ends with the current HTML", () => {
    const prompt = aiPromptFor("magic_link", "<p>{{.MagicLink}}</p>");
    expect(prompt).toContain("{{.MagicLink}}");
    expect(prompt).toContain("{{.HackathonName}}");
    expect(prompt).not.toContain("{{.Position}}");
    expect(prompt).toContain("```html\n<p>{{.MagicLink}}</p>\n```");
    expect(prompt.trimEnd().endsWith("The email I want:")).toBe(true);
  });
});

describe("isSendable", () => {
  it.each([
    ["campaign", "c1", true],
    ["automatic", "qr_email", true],
    ["automatic", "magic_link", false],
    ["decision", "decision_accepted", false],
  ] as const)("%s %s: %s", (kind, key, want) => {
    expect(isSendable(kind, key)).toBe(want);
  });
});
