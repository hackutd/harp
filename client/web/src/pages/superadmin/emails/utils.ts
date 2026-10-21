import type { RSVPStatus, UserRole } from "@/types";

import type {
  AudienceMode,
  EmailAudience,
  EmailDraft,
  EmailTemplate,
  EmailTemplateKind,
  EmailTemplateSummary,
  EmailTemplateVersion,
  VisibleStatus,
} from "./types";

/** The editable fields of a saved template or version. */
export function draftFrom(
  t: EmailTemplate | EmailTemplateVersion,
  name: string,
): EmailDraft {
  return {
    name,
    subject: t.subject,
    html: t.html,
    from_name: t.from_name,
    reply_to: t.reply_to,
    attach_qr: t.attach_qr,
    attachments: t.attachments,
  };
}

export function isDirty(draft: EmailDraft, saved: EmailTemplate): boolean {
  return (
    draft.name !== saved.name ||
    draft.subject !== saved.subject ||
    draft.html !== saved.html ||
    draft.from_name !== saved.from_name ||
    draft.reply_to !== saved.reply_to ||
    draft.attach_qr !== saved.attach_qr ||
    JSON.stringify(draft.attachments) !== JSON.stringify(saved.attachments)
  );
}

export const KIND_LABELS: Record<EmailTemplateKind, string> = {
  decision: "Decisions",
  automatic: "Automatic",
  campaign: "Custom",
};

const KIND_ORDER: EmailTemplateKind[] = ["decision", "automatic", "campaign"];

/** Groups the list into its sections, keeping the server's order inside each. */
export function groupTemplates(
  templates: EmailTemplateSummary[],
): { kind: EmailTemplateKind; templates: EmailTemplateSummary[] }[] {
  return KIND_ORDER.map((kind) => ({
    kind,
    templates: templates.filter((t) => t.kind === kind),
  }));
}

export interface TemplateSnippet {
  label: string;
  description: string;
  text: string;
}

const SHARED_VARIABLES: TemplateSnippet[] = [
  {
    label: "Name",
    description: "First name (not set on sign-in and walk-in emails)",
    text: "{{.Name}}",
  },
  { label: "Email", description: "Recipient's email", text: "{{.Email}}" },
  {
    label: "Hackathon name",
    description: "From Hackathon Settings",
    text: "{{.HackathonName}}",
  },
  {
    label: "Portal URL",
    description: "Link to the portal",
    text: "{{.PortalURL}}",
  },
  {
    label: "Sender name",
    description: "Who the email is from",
    text: "{{.From}}",
  },
];

const KEY_VARIABLES: Record<string, TemplateSnippet[]> = {
  magic_link: [
    { label: "Sign-in link", description: "Required", text: "{{.MagicLink}}" },
    {
      label: "Link lifetime",
      description: "e.g. 15 minutes",
      text: "{{.Expires}}",
    },
  ],
  walk_in_queued: [
    { label: "Queue position", description: "e.g. 7", text: "{{.Position}}" },
  ],
};

/** Blocks from the bundled layout, usable in any template that keeps it. */
export const LAYOUT_SNIPPETS: TemplateSnippet[] = [
  {
    label: "Button",
    description: "Red call-to-action button",
    text: '{{template "button" (button .PortalURL "Open the portal")}}',
  },
  {
    label: "Paragraph",
    description: "Body text in the layout's style",
    text: '<p style="{{template "p-style"}}">Text</p>',
  },
  {
    label: "Details table",
    description: "Label and value rows",
    text: '{{template "details-open"}}\n{{template "row" (row "Label" "Value")}}\n{{template "details-close"}}',
  },
  {
    label: "Banner",
    description: "The header image, attached inline",
    text: '<img src="cid:zero-day-banner.jpg" width="600" alt="" style="display: block; width: 100%; max-width: 600px; height: auto; border: 0" />',
  },
];

export function variablesFor(key: string): TemplateSnippet[] {
  return [...(KEY_VARIABLES[key] ?? []), ...SHARED_VARIABLES];
}

const bullets = (snippets: TemplateSnippet[]) =>
  snippets.map((s) => `- ${s.text} — ${s.description}`).join("\n");

/**
 * Instructions for an outside AI chat to write this template. It carries the
 * current HTML so the reply keeps the layout and can be pasted straight back.
 */
export function aiPromptFor(key: string, html: string): string {
  return `You are writing an HTML email template for a hackathon portal. The portal renders it with Go's html/template package, so your reply must be a valid Go template that I can paste into the editor as-is.

How the template is built:
- The current template is at the end of this message. Start from it and return the whole file, complete.
- If it begins with {{template "layout" .}}, keep that line, the {{define "layout"}} block and every shared block after it (p-style, caption-style, details-open, details-close, row, event-rows, button) exactly as they are. They draw the banner, signature and footer.
- Write the email by changing only these blocks: {{define "title"}} (the page title), {{define "preheader"}} (one sentence of inbox preview text), {{define "heading"}} (the big heading) and {{define "content"}} (the body).

Email HTML rules:
- Inline every style with style="...". Many clients drop <style> tags and classes.
- No JavaScript, forms, external stylesheets, web fonts or video. Use tables, not flexbox or grid, for anything side by side. The body is 600px wide.
- Images need absolute https:// URLs. The banner is already in the layout; don't add another.
- Match the layout: black text on white, with red (#d63b4f) for links and accents.

Blocks you can reuse in the content:
${bullets(LAYOUT_SNIPPETS.filter((s) => s.label !== "Banner"))}
- Rows inside a details table: (row "Label" "Value"), or accentRow, successRow and warningRow to colour the value red, green or amber.

The only variables that exist (anything else makes the save fail):
${bullets(variablesFor(key))}
Use {{if .Name}}Hi {{.Name}}!{{else}}Hi there!{{end}} where a name may be empty. Write {{ and }} only for template actions.

Don't make up dates, places, links or deadlines I haven't given you. Put a [placeholder] in square brackets wherever a fact is missing.

Reply with a subject line on its own first line (it may use the same variables), then the complete template in a single \`\`\`html code block, and nothing else.

Current template:
\`\`\`html
${html}
\`\`\`

The email I want:
`;
}

/** Emails can be sent from this page for custom emails and the QR code email. */
export function isSendable(kind: EmailTemplateKind, key: string): boolean {
  return kind === "campaign" || key === "qr_email";
}

/** Splits pasted text on commas, semicolons and whitespace; dedupes, keeps order. */
export function parseEmailList(text: string): string[] {
  const seen = new Set<string>();
  return text
    .split(/[\s,;]+/)
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e && !seen.has(e) && seen.add(e));
}

const STATUS_LABELS: Record<VisibleStatus, string> = {
  draft: "Draft",
  submitted: "Under review",
  accepted: "Accepted",
  waitlisted: "Waitlisted",
  rejected: "Rejected",
};

export const VISIBLE_STATUSES = Object.keys(STATUS_LABELS) as VisibleStatus[];

export function visibleStatusLabel(status: VisibleStatus): string {
  return STATUS_LABELS[status];
}

const ROLE_LABELS: Record<UserRole, string> = {
  hacker: "Hackers",
  admin: "Admins",
  super_admin: "Super admins",
  sponsor: "Sponsors",
};

export const AUDIENCE_ROLES = Object.keys(ROLE_LABELS) as UserRole[];

export function roleLabel(role: UserRole): string {
  return ROLE_LABELS[role];
}

/** A one-line summary of an audience for the send history. */
export function describeAudience(a: EmailAudience): string {
  if (a.mode === "list") {
    const n = a.emails?.length ?? 0;
    return `Pasted list of ${n} address${n === 1 ? "" : "es"}`;
  }
  const parts: string[] = [];
  if (a.roles?.length) parts.push(a.roles.map(roleLabel).join(" or "));
  if (a.statuses?.length)
    parts.push(a.statuses.map(visibleStatusLabel).join(" or "));
  if (a.rsvp?.length) parts.push(`RSVP ${a.rsvp.join(" or ")}`);
  if (a.travel_rsvp?.length)
    parts.push(`travel RSVP ${a.travel_rsvp.join(" or ")}`);
  if (a.checked_in !== undefined)
    parts.push(a.checked_in ? "checked in" : "not checked in");
  if (a.scan_types?.length)
    parts.push(`scanned for ${a.scan_types.join(" or ")}`);
  if (a.walk_in !== undefined)
    parts.push(a.walk_in ? "walk-ins" : "not walk-ins");
  return parts.length ? parts.join(", ") : "Everyone";
}

export type TriState = "any" | "yes" | "no";

/** The send dialog's audience controls, before they become an EmailAudience. */
export interface AudienceForm {
  mode: AudienceMode;
  statuses: VisibleStatus[];
  rsvp: RSVPStatus[];
  travel_rsvp: RSVPStatus[];
  checked_in: TriState;
  walk_in: TriState;
  scan_types: string[];
  roles: UserRole[];
  emailsText: string;
}

export const EMPTY_AUDIENCE_FORM: AudienceForm = {
  mode: "filter",
  statuses: [],
  rsvp: [],
  travel_rsvp: [],
  checked_in: "any",
  walk_in: "any",
  scan_types: [],
  roles: [],
  emailsText: "",
};

const triState = (v: TriState) => (v === "any" ? undefined : v === "yes");

/** The audience to send; null for a pasted list with no addresses yet. */
export function audienceFromForm(f: AudienceForm): EmailAudience | null {
  if (f.mode === "list") {
    const emails = parseEmailList(f.emailsText);
    return emails.length ? { mode: "list", emails } : null;
  }
  const a: EmailAudience = { mode: "filter" };
  if (f.statuses.length) a.statuses = f.statuses;
  if (f.rsvp.length) a.rsvp = f.rsvp;
  if (f.travel_rsvp.length) a.travel_rsvp = f.travel_rsvp;
  if (f.scan_types.length) a.scan_types = f.scan_types;
  if (f.roles.length) a.roles = f.roles;
  const checkedIn = triState(f.checked_in);
  if (checkedIn !== undefined) a.checked_in = checkedIn;
  const walkIn = triState(f.walk_in);
  if (walkIn !== undefined) a.walk_in = walkIn;
  return a;
}
