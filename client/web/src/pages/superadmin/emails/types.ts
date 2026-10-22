export type EmailTemplateKind = "decision" | "automatic" | "campaign";

export interface EmailTemplateSummary {
  key: string;
  name: string;
  kind: EmailTemplateKind;
  description: string;
  customized: boolean;
  updated_at: string | null;
}

export interface EmailTemplate {
  key: string;
  name: string;
  subject: string;
  html: string;
  from_name: string;
  reply_to: string;
  attach_qr: boolean;
  created_at: string;
  updated_at: string;
}

export interface EmailTemplateResponse {
  template: EmailTemplate;
  kind: EmailTemplateKind;
  description: string;
  customized: boolean;
  /** A built-in email's bundled content; null for a custom campaign. */
  default: EmailTemplate | null;
}

export interface EmailTemplateListResponse {
  templates: EmailTemplateSummary[];
}

export interface EmailTemplateVersion {
  id: string;
  subject: string;
  html: string;
  from_name: string;
  reply_to: string;
  attach_qr: boolean;
  created_by_email: string | null;
  created_at: string;
}

export interface EmailTemplateVersionsResponse {
  versions: EmailTemplateVersion[];
}

/** The editable fields of a template, as sent on save, preview and test. */
export interface EmailDraft {
  name: string;
  subject: string;
  html: string;
  from_name: string;
  reply_to: string;
  attach_qr: boolean;
}

export interface EmailPreview {
  subject: string;
  html: string;
  /** Why the template can't be saved or sent as it stands; empty when fine. */
  problem: string;
}

export interface TestEmailResponse {
  sent_to: string;
}
