import { getRequest } from "@/shared/lib/api";
import type { ApiResponse, HackerLinkListResponse } from "@/types";

const HTTP_URL_RE = /^https?:\/\//i;

// Links render as anchor hrefs and Notion iframe srcs, so drop anything that
// is not http(s) even though the API already rejects other schemes.
export async function fetchHackerLinks(
  signal?: AbortSignal,
): Promise<ApiResponse<HackerLinkListResponse>> {
  const res = await getRequest<HackerLinkListResponse>(
    "/hacker-links",
    "hacker links",
    signal,
  );
  if (res.data) {
    res.data.hacker_links = res.data.hacker_links.filter((link) =>
      HTTP_URL_RE.test(link.url.trim()),
    );
  }
  return res;
}

// Hackathon identity and key dates, configured by super admins. Kickoff is the
// hackathon start date rather than a separately configured date.
export interface HackathonConfig {
  hackathon_name: string;
  contact_email: string;
  application_due_date: string;
  start_date: string | null;
  end_date: string | null;
  // RFC 3339 instant; null when no priority deadline is set.
  priority_deadline: string | null;
}

export async function fetchHackathonConfig(
  signal?: AbortSignal,
): Promise<ApiResponse<HackathonConfig>> {
  return getRequest<HackathonConfig>(
    "/hackathon-config",
    "hackathon config",
    signal,
  );
}

export async function fetchApplicationsEnabled(
  signal?: AbortSignal,
): Promise<ApiResponse<{ enabled: boolean }>> {
  return getRequest<{ enabled: boolean }>(
    "/applications/enabled",
    "applications status",
    signal,
  );
}
