export interface SponsorAccess {
  id: string;
  sponsor_id: string;
  sponsor_name: string;
  /** Exactly one of email and domain is set. */
  email: string | null;
  domain: string | null;
  expires_at: string;
  created_at: string;
  updated_at: string;
}

export interface SponsorAccessPayload {
  sponsor_id: string;
  email?: string;
  domain?: string;
  expires_at: string;
}

export interface SponsorPortalSettings {
  /** The application checkbox an applicant ticks to be shown; "" shows nobody. */
  consent_field: string;
  visible_fields: string[];
}

export interface SponsorOption {
  id: string;
  name: string;
}
