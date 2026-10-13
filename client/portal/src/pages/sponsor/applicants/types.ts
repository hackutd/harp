import type { ApplicationSchemaField, ApplicationStatus } from "@/types";

export interface SponsorConfig {
  /** Empty for a super admin previewing the portal. */
  sponsor_name: string;
  /** Empty for a super admin previewing the portal. */
  sponsor_id: string;
  /** Empty for a super admin previewing the portal. */
  sponsor_tier: string;
  /** Null for a super admin previewing the portal. */
  expires_at: string | null;
  /**
   * How the signed-in sponsor was admitted: exactly one is set. Their own
   * email when only that address may sign in; the domain when anyone with an
   * address on it may. Both empty for a super admin previewing the portal.
   */
  access_email: string;
  access_domain: string;
  /** False until a super admin picks the consent checkbox; nobody is shown. */
  consent_configured: boolean;
  /** The application fields sponsors can see and filter on, in form order. */
  fields: ApplicationSchemaField[];
  /**
   * Applications submitted by this instant are priority. Null when the
   * organizers set none, in which case nobody is and the filter is hidden.
   */
  priority_deadline: string | null;
  /** True once the organizers pick the interest question; shows the filter. */
  interest_configured: boolean;
  /**
   * May interview on site: Title, Platinum, a special offer, or a super admin
   * preview. Without it the interest filter is hidden and refused.
   */
  onsite_interviews: boolean;
  /** How many resumes one zip download holds; a pool is downloaded in parts. */
  zip_part_size: number;
}

export interface SponsorApplicant {
  id: string;
  first_name: string | null;
  last_name: string | null;
  email: string;
  has_resume: boolean;
  checked_in: boolean;
  /** Starred by anyone at the viewer's sponsor. */
  starred: boolean;
  /** Marked viewed by anyone at the viewer's sponsor. */
  viewed: boolean;
  /** When they first submitted; priority when by the deadline. */
  submitted_at: string | null;
  /** Only the answers to the fields in SponsorConfig.fields. */
  responses: Record<string, unknown>;
}

/** Counts over the whole consented pool; starred and viewed are the team's. */
export interface SponsorApplicantStats {
  total: number;
  with_resume: number;
  starred: number;
  viewed: number;
}

export interface SponsorApplicantListResult {
  applicants: SponsorApplicant[];
  next_cursor?: string | null;
  prev_cursor?: string | null;
  has_more: boolean;
  /** Every match of the query, not just this page: what an export covers. */
  total_count: number;
  /** How many of those matches uploaded a resume: what the zip covers. */
  resume_count: number;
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
  /** Only applicants the sponsor's team starred (the Starred tab). */
  starred: boolean;
  /** Only applicants the team has (true) or has not (false) marked viewed. */
  viewed: boolean | null;
  /** Only applicants who shared their profile at the sponsor's booth. */
  booth: boolean;
  /** Only applicants who submitted by the priority deadline. */
  priority: boolean;
  /** Only applicants who asked for interviews, submitted by the deadline. */
  interest: boolean;
  /** Only this review status, unreleased decisions included; null is all. */
  status: ApplicationStatus | null;
  /** Keyed by field id; a field without an entry is not filtered. */
  filters: Record<string, FieldFilter>;
}

export interface PageParams {
  cursor?: string;
  direction?: "forward" | "backward";
}

/** One recruiter's note, shared with everyone at the same sponsor. */
export interface SponsorApplicantNote {
  author_id: string;
  author_email: string;
  notes: string;
  updated_at: string;
}
