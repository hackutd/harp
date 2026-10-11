import { buildUrl, getRequest } from "@/shared/lib/api";
import type { ApiResponse } from "@/types";

import type {
  SponsorApplicant,
  SponsorApplicantListResult,
  SponsorConfig,
} from "./types";

export async function fetchSponsorConfig(
  signal?: AbortSignal,
): Promise<ApiResponse<SponsorConfig>> {
  return getRequest<SponsorConfig>(
    "/sponsor/config",
    "sponsor portal settings",
    signal,
  );
}

export async function fetchSponsorApplicants(
  params: URLSearchParams,
  signal?: AbortSignal,
): Promise<ApiResponse<SponsorApplicantListResult>> {
  const qs = params.toString();
  return getRequest<SponsorApplicantListResult>(
    `/sponsor/applicants${qs ? `?${qs}` : ""}`,
    "applicants",
    signal,
  );
}

export async function fetchSponsorApplicant(
  id: string,
  signal?: AbortSignal,
): Promise<ApiResponse<{ applicant: SponsorApplicant }>> {
  return getRequest<{ applicant: SponsorApplicant }>(
    `/sponsor/applicants/${id}`,
    "applicant",
    signal,
  );
}

export async function fetchSponsorResumeURL(
  id: string,
): Promise<ApiResponse<{ download_url: string }>> {
  return getRequest<{ download_url: string }>(
    `/sponsor/applicants/${id}/resume-url`,
    "resume",
  );
}

/**
 * A plain link to a download, so the browser streams the file itself rather
 * than holding a large zip in memory.
 */
export function sponsorDownloadURL(
  file: "export.csv" | "resumes.zip",
  params: URLSearchParams,
): string {
  const qs = params.toString();
  return buildUrl(`/sponsor/applicants/${file}${qs ? `?${qs}` : ""}`);
}
