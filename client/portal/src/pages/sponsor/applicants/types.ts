import type { ApplicationSchemaField } from "@/types";

export interface SponsorConfig {
  /** Empty for a super admin previewing the portal. */
  sponsor_name: string;
  /** Null for a super admin previewing the portal. */
  expires_at: string | null;
  /** False until a super admin picks the consent checkbox; nobody is shown. */
  consent_configured: boolean;
  /** The application fields sponsors can see and filter on, in form order. */
  fields: ApplicationSchemaField[];
}

export interface SponsorApplicant {
  id: string;
  first_name: string | null;
  last_name: string | null;
  email: string;
  has_resume: boolean;
  checked_in: boolean;
  /** Only the answers to the fields in SponsorConfig.fields. */
  responses: Record<string, unknown>;
}

export interface SponsorApplicantListResult {
  applicants: SponsorApplicant[];
  next_cursor?: string | null;
  prev_cursor?: string | null;
  has_more: boolean;
}

export type FilterOp = "in" | "any" | "contains" | "range" | "checked";

/** One field filter, in the shape the API's `filters` param takes. */
export interface FieldFilter {
  field: string;
  op: FilterOp;
  values?: string[];
  min?: number;
  max?: number;
}

export interface SponsorQuery {
  search: string;
  checkedIn: boolean | null;
  /** Keyed by field id; a field without an entry is not filtered. */
  filters: Record<string, FieldFilter>;
}

export interface PageParams {
  cursor?: string;
  direction?: "forward" | "backward";
}
