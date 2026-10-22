import { describe, expect, it } from "vitest";

import type { EmailTemplate, EmailTemplateSummary } from "./types";
import { draftFrom, groupTemplates, isDirty, variablesFor } from "./utils";

function makeTemplate(overrides: Partial<EmailTemplate> = {}): EmailTemplate {
  return {
    key: "decision_accepted",
    name: "Accepted",
    subject: "Welcome to {{.HackathonName}}",
    html: "<p>Hi {{.Name}}</p>",
    from_name: "",
    reply_to: "",
    attach_qr: false,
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
