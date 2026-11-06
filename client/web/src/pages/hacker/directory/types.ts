export type DirectoryPace = "vibing" | "steady" | "locked_in" | "no_sleep";

export type ContactType = "phone" | "linkedin" | "instagram" | "other";

export interface DirectoryContact {
  type: ContactType;
  label?: string;
  value: string;
}

export interface DirectoryConnection {
  id: string;
  /** A declined request still reads as pending to whoever sent it. */
  status: "pending" | "accepted";
  outgoing: boolean;
  note: string | null;
  created_at: string;
}

/** Organizer covers admins and super admins. */
export type DirectoryRole = "hacker" | "organizer" | "sponsor";

export interface DirectoryMember {
  user_id: string;
  first_name: string | null;
  role: DirectoryRole;
  /** A sponsor's company. */
  company: string | null;
  /** The hacker's team, if they're on one. */
  team_name: string | null;
  team_id: string | null;
  display_name: string | null;
  pronouns: string | null;
  /** One-line role, organizers and sponsors only. */
  title: string | null;
  icebreaker_question: string | null;
  icebreaker_answer: string | null;
  skills: string[];
  interests: string[];
  pace: DirectoryPace | null;
  /** How many more teammates they want, 0-3; null if unanswered. */
  teammates_wanted: number | null;
  contacts: DirectoryContact[];
  /** Only for yourself and accepted connections. */
  discord: string | null;
  hidden: boolean;
  connection: DirectoryConnection | null;
  photo_url: string | null;
  /** A smaller photo_url, for grid cards and avatars. */
  photo_thumb_url: string | null;
  /** They took their own card out of the directory. */
  hidden_by_self: boolean;
}

export interface DirectoryStatus {
  access: boolean;
  welcomed: boolean;
  pending_requests: number;
}

export interface DirectoryMe {
  member: DirectoryMember;
  discord_locked: boolean;
  hidden: boolean;
}

export interface DirectoryProfileInput {
  display_name: string;
  pronouns: string;
  title?: string;
  icebreaker_question: string;
  icebreaker_answer: string;
  skills: string[];
  interests: string[];
  pace: DirectoryPace | null;
  teammates_wanted: number | null;
  contacts: DirectoryContact[];
  discord_username?: string;
}

/**
 * "booth" is sponsors only: hackers who shared at their booth. "teams" is
 * everyone but sponsors.
 */
export type DirectoryTab =
  | "all"
  | "requests"
  | "connections"
  | "booth"
  | "teams";

/** A team on the Teams tab. */
export interface DirectoryTeam {
  id: string;
  name: string;
  photo_url: string | null;
  /** Everyone on the team, listed or not. */
  size: number;
  /** Members and unanswered invites have reached the cap. */
  full: boolean;
  /** Only the members whose card you could open; you are left out. */
  members: DirectoryMember[];
}

export interface DirectoryTeamsPage {
  teams: DirectoryTeam[];
  total: number;
  page_size: number;
}

/** One page of the directory, plus what the page needs about the whole of it. */
export interface DirectoryPage {
  members: DirectoryMember[];
  /** Matches across every page. */
  total: number;
  page_size: number;
  /** Cards others can see, yours included. */
  listed: number;
  /** Listed sponsors' companies, for the filter. */
  companies: string[];
  /** Your own card, which the list leaves out. */
  me: DirectoryMember | null;
}

export interface DirectoryQuery {
  offset: number;
  limit: number;
  seed: string;
  query: string;
  interests: string[];
  paces: DirectoryPace[];
  /** How many more teammates they want (0-3); empty means any. */
  teammates: number[];
  roles: DirectoryRole[];
  companies: string[];
  /** discover is everyone but your connections, for the phone feed. */
  tab: DirectoryTab | "discover";
}

/** A sponsor's booth page, opened from the booth's QR. */
export interface DirectoryBooth {
  id: string;
  name: string;
  tier: string;
  description: string;
  website_url: string;
  /** The caller shared their profile here (hackers only). */
  shared: boolean;
}

/** A sponsor's booth page, opened from the booth's QR. */
export interface DirectoryBooth {
  id: string;
  name: string;
  tier: string;
  description: string;
  website_url: string;
  /** The caller shared their profile here (hackers only). */
  shared: boolean;
}
