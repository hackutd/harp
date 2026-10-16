import { getRequest } from "@/shared/lib/api";

export interface SponsorTeamMember {
  user_id: string;
  email: string;
  /** Set only when their directory card can be opened. */
  display_name: string | null;
  photo_url: string | null;
}

export function fetchSponsorTeam(signal?: AbortSignal) {
  return getRequest<{ members: SponsorTeamMember[] }>(
    "/sponsor/team",
    "sponsor team",
    signal,
  );
}
