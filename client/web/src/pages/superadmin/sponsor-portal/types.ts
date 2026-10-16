import type { UserRole } from "@/types";

export interface SponsorAccess {
  id: string;
  sponsor_id: string;
  sponsor_name: string;
  /** Exactly one of email and domain is set. */
  email: string | null;
  domain: string | null;
  expires_at: string;
  sponsor_tier: string;
  /** The special offer of on-site interviews; Title and Platinum have them anyway. */
  onsite_interviews: boolean;
  created_at: string;
  updated_at: string;
}

export interface SponsorAccessPayload {
  sponsor_id: string;
  email?: string;
  domain?: string;
  expires_at: string;
  onsite_interviews: boolean;
}

/** An account that already exists for a granted email or domain. */
export interface ExistingUser {
  id: string;
  email: string;
  role: UserRole;
  first_name: string | null;
  last_name: string | null;
}

/**
 * What saving an access entry returns: the entry plus the accounts it
 * already matches. Those keep their role; a hacker among them is offered the
 * sponsor portal at sign-in, or can be switched to it here.
 */
export interface SavedSponsorAccess extends SponsorAccess {
  existing_users: ExistingUser[];
  /** All matches, even when existing_users is capped. */
  existing_user_count: number;
}

export interface SponsorPortalSettings {
  /** The application checkbox an applicant ticks to be shown; "" shows nobody. */
  consent_field: string;
  visible_fields: string[];
  /** The select question behind the sponsors' Interest filter; "" hides it. */
  interest_field: string;
  /** The answer to interest_field that means interested. */
  interest_option: string;
}

export interface SponsorOption {
  id: string;
  name: string;
  tier: string;
}
