import { getRequest, postRequest } from "@/shared/lib/api";
import type { ApiResponse, Application } from "@/types";

import type {
  ApplicationListResult,
  ApplicationStats,
  ApplicationTimeline,
  EventTimeline,
  FetchParams,
} from "./types";

export interface ForfeitRSVPsResult {
  forfeited: number;
  /** Already RSVP'd, or their acceptance is not released yet. */
  skipped: number;
}

/**
 * Gives up the spots of accepted hackers who never RSVP'd (super admin). They
 * can no longer RSVP or check in until an RSVP reset reopens the spot.
 */
export async function forfeitRSVPs(
  applicationIds: string[],
): Promise<ApiResponse<ForfeitRSVPsResult>> {
  return postRequest<ForfeitRSVPsResult>(
    "/superadmin/applications/rsvp/forfeit",
    { application_ids: applicationIds },
    "RSVP spots",
  );
}

interface ResumeDownloadURLResponse {
  download_url: string;
}

/**
 * Fetch paginated applications with optional status filter
 */
export async function fetchApplications(
  params?: FetchParams,
  signal?: AbortSignal,
): Promise<ApiResponse<ApplicationListResult>> {
  const queryParams = new URLSearchParams();

  if (params?.status) {
    queryParams.set("status", params.status);
  }

  if (params?.travel_status) {
    queryParams.set("travel_status", params.travel_status);
  }

  if (params?.rsvp_status) {
    queryParams.set("rsvp_status", params.rsvp_status);
  }

  if (params?.travel_rsvp_status) {
    queryParams.set("travel_rsvp_status", params.travel_rsvp_status);
  }

  if (params?.has_receipts !== undefined) {
    queryParams.set("has_receipts", String(params.has_receipts));
  }

  if (params?.travel_requested !== undefined) {
    queryParams.set("travel_requested", String(params.travel_requested));
  }

  if (params?.checked_in != null) {
    queryParams.set("checked_in", String(params.checked_in));
  }

  if (params?.cursor) {
    queryParams.set("cursor", params.cursor);
  }

  if (params?.direction) {
    queryParams.set("direction", params.direction);
  }

  if (params?.search) {
    queryParams.set("search", params.search);
  }

  if (params?.sort_by) {
    queryParams.set("sort_by", params.sort_by);
  }

  const queryString = queryParams.toString();
  const endpoint = `/admin/applications${queryString ? `?${queryString}` : ""}`;

  return getRequest<ApplicationListResult>(endpoint, "applications", signal);
}

/**
 * Fetch application statistics
 */
export async function fetchApplicationStats(
  signal?: AbortSignal,
): Promise<ApiResponse<ApplicationStats>> {
  return getRequest<ApplicationStats>(
    "/admin/applications/stats",
    "stats",
    signal,
  );
}

/**
 * Fetch per-day started/submitted counts, bucketed by day in timeZone
 */
export async function fetchApplicationTimeline(
  timeZone: string,
  signal?: AbortSignal,
): Promise<ApiResponse<ApplicationTimeline>> {
  const qs = new URLSearchParams({ tz: timeZone }).toString();
  return getRequest<ApplicationTimeline>(
    `/admin/applications/stats/timeline?${qs}`,
    "application timeline",
    signal,
  );
}

/**
 * Fetch per-hour check-in and other scan counts, bucketed by hour in timeZone
 */
export async function fetchEventTimeline(
  timeZone: string,
  signal?: AbortSignal,
): Promise<ApiResponse<EventTimeline>> {
  const qs = new URLSearchParams({ tz: timeZone }).toString();
  return getRequest<EventTimeline>(
    `/admin/applications/stats/event-timeline?${qs}`,
    "event timeline",
    signal,
  );
}

/**
 * Fetch a single application by ID
 */
export async function fetchApplicationById(
  id: string,
  signal?: AbortSignal,
): Promise<ApiResponse<Application>> {
  return getRequest<Application>(
    `/admin/applications/${id}`,
    "application",
    signal,
  );
}

/**
 * Fetch a signed resume URL for admin viewing
 */
export async function fetchApplicationResumeURL(
  id: string,
): Promise<ApiResponse<ResumeDownloadURLResponse>> {
  return getRequest<ResumeDownloadURLResponse>(
    `/admin/applications/${id}/resume-url`,
    "resume",
  );
}
