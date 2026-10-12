export interface LegalConfig {
  privacy_policy_url: string;
  terms_url: string;
  contact_email: string;
}

export interface SharedTicket {
  first_name: string;
  name: string;
  start_date: string | null;
  end_date: string | null;
}
