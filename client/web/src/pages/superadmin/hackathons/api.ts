import { getRequest } from "@/shared/lib/api";
import type { ApiResponse } from "@/types";

export interface Hackathon {
  id: string;
  /** From the hackathon's own settings; empty until someone sets it. */
  name: string;
  /** YYYY-MM-DD, from the hackathon's own settings. */
  start_date: string | null;
  end_date: string | null;
  /** The one hackers, sponsors and admins work in. */
  is_current: boolean;
  created_at: string;
}

export function fetchHackathons(
  signal?: AbortSignal,
): Promise<ApiResponse<{ hackathons: Hackathon[] }>> {
  return getRequest("/superadmin/hackathons", "hackathons", signal);
}
