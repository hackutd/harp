import { buildUrl, getRequest, putRequest } from "@/shared/lib/api";
import type { ApiResponse } from "@/types";

import type {
  SponsorApplicant,
  SponsorApplicantListResult,
  SponsorApplicantNote,
  SponsorApplicantStats,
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

export async function fetchSponsorStats(
  signal?: AbortSignal,
): Promise<ApiResponse<SponsorApplicantStats>> {
  return getRequest<SponsorApplicantStats>(
    "/sponsor/applicants/stats",
    "applicant stats",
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

export async function fetchSponsorNotes(
  id: string,
  signal?: AbortSignal,
): Promise<ApiResponse<{ notes: SponsorApplicantNote[] }>> {
  return getRequest<{ notes: SponsorApplicantNote[] }>(
    `/sponsor/applicants/${id}/notes`,
    "notes",
    signal,
  );
}

/** Saves the signed-in recruiter's note; blank deletes it. */
export async function saveSponsorNote(
  id: string,
  notes: string,
): Promise<ApiResponse<{ notes: SponsorApplicantNote[] }>> {
  return putRequest<{ notes: SponsorApplicantNote[] }>(
    `/sponsor/applicants/${id}/notes`,
    { notes },
    "note",
  );
}

export async function setSponsorStar(
  id: string,
  starred: boolean,
): Promise<ApiResponse<{ starred: boolean }>> {
  return putRequest<{ starred: boolean }>(
    `/sponsor/applicants/${id}/star`,
    { starred },
    "star",
  );
}

export async function setSponsorViewed(
  id: string,
  viewed: boolean,
): Promise<ApiResponse<{ viewed: boolean }>> {
  return putRequest<{ viewed: boolean }>(
    `/sponsor/applicants/${id}/viewed`,
    { viewed },
    "viewed",
  );
}

/**
 * The URL of a download. A resume zip is handed to the browser as a plain
 * link so it streams rather than sitting in memory; it holds one `part` of
 * the matching resumes (SponsorConfig.zip_part_size each), counted from 1.
 */
export function sponsorDownloadURL(
  file: "export.csv" | "resumes.zip",
  params: URLSearchParams,
  part?: number,
): string {
  const withPart = new URLSearchParams(params);
  if (part !== undefined) withPart.set("part", String(part));
  const qs = withPart.toString();
  return buildUrl(`/sponsor/applicants/${file}${qs ? `?${qs}` : ""}`);
}
