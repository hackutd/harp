import { type HardwareRequestMember, memberName } from "./hardware";

/** A row in a team's member tree: a line down the left, a branch to the row. */
export const TEAM_BRANCH_CLASS =
  "relative pl-6 before:absolute before:top-0 before:left-0 before:h-full before:border-l before:border-ink/15 last:before:h-1/2 after:absolute after:top-1/2 after:left-0 after:w-4 after:border-t after:border-ink/15";

/** Someone on a team, shaped like a hardware request member. */
export interface TeamMember extends HardwareRequestMember {
  photo_url?: string;
}

export interface TeamInvite {
  id: string;
  team_id: string;
  team_name: string;
  /** How many people are on the team now. */
  team_size: number;
  team_photo_url?: string | null;
  invitee_id: string;
  invitee_email: string;
  invitee_first_name: string | null;
  invitee_last_name: string | null;
  inviter_email: string | null;
  inviter_first_name: string | null;
  created_at: string;
}

export interface Team {
  id: string;
  name: string;
  photo_url: string | null;
  members: TeamMember[];
  /** Invites the team sent that are still unanswered. */
  invites: TeamInvite[];
  created_at: string;
}

export interface MyTeamResponse {
  team: Team | null;
  /** Invites waiting on the caller. */
  invites: TeamInvite[];
  max_team_size: number;
}

/** Who sent an invite, as the invitee reads it. */
export function inviterName(invite: TeamInvite): string {
  return invite.inviter_first_name || invite.inviter_email || "A hacker";
}

/** Who an invite went to, as the team reads it. */
export function inviteeName(invite: TeamInvite): string {
  const name = [invite.invitee_first_name, invite.invitee_last_name]
    .filter(Boolean)
    .join(" ")
    .trim();
  return name || invite.invitee_email;
}

/** Initials for an avatar fallback. */
export function initialsOf(text: string): string {
  return (
    text
      .split(/\s+/)
      .filter(Boolean)
      .map((p) => p[0])
      .slice(0, 2)
      .join("")
      .toUpperCase() || "?"
  );
}

/** No one to hack with yet: no team, or a team of one with no invite out. */
export function isSolo(team: Team | null): boolean {
  return !team || (team.members.length === 1 && team.invites.length === 0);
}

export { memberName };
