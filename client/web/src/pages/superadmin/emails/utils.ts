import type {
  EmailDraft,
  EmailTemplate,
  EmailTemplateKind,
  EmailTemplateSummary,
  EmailTemplateVersion,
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
  };
}

export function isDirty(draft: EmailDraft, saved: EmailTemplate): boolean {
  return (
    draft.name !== saved.name ||
    draft.subject !== saved.subject ||
    draft.html !== saved.html ||
    draft.from_name !== saved.from_name ||
    draft.reply_to !== saved.reply_to ||
    draft.attach_qr !== saved.attach_qr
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
