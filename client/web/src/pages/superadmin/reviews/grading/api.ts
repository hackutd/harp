import type { ResumeUploadURLResponse } from "@/pages/hacker/apply/api";
import {
  deleteRequest,
  getRequest,
  patchRequest,
  postRequest,
} from "@/shared/lib/api";
import type {
  ApiResponse,
  Application,
  ApplicationSchemaField,
  ApplicationStatus,
  RSVPStatus,
} from "@/types";

/** Any status, including "draft" to reopen the application for the hacker. */
export async function setApplicationStatus(
  id: string,
  status: ApplicationStatus,
): Promise<ApiResponse<{ application: Application }>> {
  return patchRequest<{ application: Application }>(
    `/superadmin/applications/${id}/status`,
    { status },
    "application status",
  );
}

export async function setApplicationTravelStatus(
  id: string,
  travelStatus: "approved" | "rejected" | "pending",
  approvedAmountCents?: number,
): Promise<ApiResponse<{ application: Application }>> {
  return patchRequest<{ application: Application }>(
    `/superadmin/applications/${id}/travel-status`,
    {
      travel_status: travelStatus,
      ...(approvedAmountCents !== undefined
        ? { approved_amount_cents: approvedAmountCents }
        : {}),
    },
    "travel status",
  );
}

/**
 * Clears a hacker's one-shot RSVP so they can claim or decline their spot
 * again. The travel RSVP goes with it — it only exists under a confirmed RSVP.
 */
export async function resetApplicationRSVP(
  id: string,
): Promise<ApiResponse<{ application: Application }>> {
  return postRequest<{ application: Application }>(
    `/superadmin/applications/${id}/rsvp/reset`,
    {},
    "RSVP reset",
  );
}

/** Overrides the RSVP; going back to pending is resetApplicationRSVP. */
export async function setApplicationRSVPStatus(
  id: string,
  rsvpStatus: Exclude<RSVPStatus, "pending">,
): Promise<ApiResponse<{ application: Application }>> {
  return patchRequest<{ application: Application }>(
    `/superadmin/applications/${id}/rsvp-status`,
    { rsvp_status: rsvpStatus },
    "RSVP status",
  );
}

/** Shows this one application's current decision to its hacker now. */
export async function releaseApplicationDecision(
  id: string,
): Promise<ApiResponse<{ application: Application }>> {
  return postRequest<{ application: Application }>(
    `/superadmin/applications/${id}/release`,
    {},
    "decision release",
  );
}

/** Records a check-in scan for the hacker, skipping the scanner's gates. */
export async function checkInApplication(
  id: string,
): Promise<ApiResponse<{ checked_in_at: string; meal_group: string | null }>> {
  return postRequest<{ checked_in_at: string; meal_group: string | null }>(
    `/superadmin/applications/${id}/check-in`,
    {},
    "check-in",
  );
}

export async function undoApplicationCheckIn(
  id: string,
): Promise<ApiResponse<{ removed: number }>> {
  return deleteRequest<{ removed: number }>(
    `/superadmin/applications/${id}/check-in`,
    "check-in",
  );
}

/**
 * Clears a hacker's submitted travel form and deletes their uploaded receipts.
 * Also the way to unpin the travel decision once the form has been submitted.
 */
export async function resetApplicationTravelRSVP(
  id: string,
): Promise<ApiResponse<{ application: Application }>> {
  return postRequest<{ application: Application }>(
    `/superadmin/applications/${id}/travel-rsvp/reset`,
    {},
    "travel form reset",
  );
}

export interface TravelReceiptURL {
  path: string;
  download_url: string;
}

export async function fetchTravelRSVPSchema(
  signal?: AbortSignal,
): Promise<ApiResponse<{ fields: ApplicationSchemaField[] }>> {
  return getRequest<{ fields: ApplicationSchemaField[] }>(
    "/superadmin/settings/travel-rsvp-schema",
    "travel RSVP schema",
    signal,
  );
}

export async function fetchTravelReceiptURLs(
  applicationId: string,
  signal?: AbortSignal,
): Promise<ApiResponse<{ receipts: TravelReceiptURL[] }>> {
  return getRequest<{ receipts: TravelReceiptURL[] }>(
    `/admin/applications/${applicationId}/travel-receipt-urls`,
    "travel receipts",
    signal,
  );
}

interface AdminUpdateApplicationPayload {
  /** Merged into the stored answers; null removes an answer. */
  responses?: Record<string, unknown>;
  resume_path?: string;
}

/** Edits a hacker's application in any status. Returns it with its schema. */
export async function updateApplicationAsAdmin(
  id: string,
  payload: AdminUpdateApplicationPayload,
): Promise<ApiResponse<Application>> {
  return patchRequest<Application>(
    `/superadmin/applications/${id}`,
    payload,
    "application",
  );
}

/** Signed URL for a resume owned by the application's hacker. */
export async function requestApplicationResumeUploadURL(
  id: string,
): Promise<ApiResponse<ResumeUploadURLResponse>> {
  return postRequest<ResumeUploadURLResponse>(
    `/superadmin/applications/${id}/resume-upload-url`,
    {},
    "resume upload url",
  );
}

export async function deleteApplicationResume(
  id: string,
): Promise<ApiResponse<Application>> {
  return deleteRequest<Application>(
    `/superadmin/applications/${id}/resume`,
    "resume",
  );
}
