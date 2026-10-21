import type { RSVPStatus, UserRole } from "@/types";

export type EmailTemplateKind = "decision" | "automatic" | "campaign";

export interface EmailTemplateSummary {
  key: string;
  name: string;
  kind: EmailTemplateKind;
  description: string;
  customized: boolean;
  updated_at: string | null;
}

/** A PDF attached to every send of a template. */
export interface EmailAttachment {
  id: string;
  filename: string;
}

export interface EmailTemplate {
  key: string;
  name: string;
  subject: string;
  html: string;
  from_name: string;
  reply_to: string;
  attach_qr: boolean;
  attachments: EmailAttachment[];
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
  attachments: EmailAttachment[];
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
  attachments: EmailAttachment[];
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

export type AudienceMode = "filter" | "list";

/** The status a hacker sees: submitted means under review, not yet released. */
export type VisibleStatus =
  | "draft"
  | "submitted"
  | "accepted"
  | "waitlisted"
  | "rejected";

/**
 * Who a send reaches. In filter mode every set filter must match; in list
 * mode only the pasted emails count.
 */
export interface EmailAudience {
  mode: AudienceMode;
  statuses?: VisibleStatus[];
  rsvp?: RSVPStatus[];
  travel_rsvp?: RSVPStatus[];
  checked_in?: boolean;
  scan_types?: string[];
  walk_in?: boolean;
  roles?: UserRole[];
  emails?: string[];
}

export interface EmailRecipient {
  email: string;
  /** Null for a pasted address with no account. */
  user_id: string | null;
  first_name: string | null;
  already_sent: boolean;
}

export interface EmailAudienceResponse {
  total: number;
  already_sent: number;
  without_account: number;
  sample: EmailRecipient[];
}

export interface SendEmailPayload {
  template_key: string;
  audience: EmailAudience;
  skip_already_sent: boolean;
  send_push: boolean;
}

export interface SendEmailResponse {
  send_id: string;
  queued: number;
  skipped: number;
  push_recipients: number;
}

export interface EmailSend {
  id: string;
  template_key: string;
  template_name: string;
  audience: EmailAudience;
  sent_by_email: string | null;
  total: number;
  sent: number;
  failed: number;
  created_at: string;
  /** Null while sending, or if a restart cut the send short. */
  finished_at: string | null;
}

export interface EmailSendListResponse {
  sends: EmailSend[];
}

export interface EmailSendFailure {
  email: string;
  error: string;
}

export interface EmailSendFailuresResponse {
  failures: EmailSendFailure[];
}
