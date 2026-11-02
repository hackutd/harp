export interface SponsorPrize {
  place: string;
  prize: string;
}

/** The fields the sponsor form edits. A sponsor has a challenge iff challenge_title is set. */
export interface SponsorPayload {
  name: string;
  tier: string;
  website_url: string;
  description: string;
  display_order: number;
  /** Kept off the public sponsor wall; its challenge still lists as a track. */
  hidden: boolean;
  challenge_title: string;
  challenge_statement: string;
  challenge_resources_url: string;
  challenge_prizes: SponsorPrize[];
}

export interface Sponsor extends SponsorPayload {
  id: string;
  /** Versioned logo URL, or "" without a logo. */
  logo_url: string;
  created_at: string;
  updated_at: string;
}

export interface SponsorListResponse {
  sponsors: Sponsor[];
}
