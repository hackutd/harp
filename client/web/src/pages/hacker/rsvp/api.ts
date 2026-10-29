import { getRequest, postRequest } from "@/shared/lib/api";
import type { ApiResponse } from "@/types";

import type { RSVPInfo, SubmitRSVPPayload } from "./types";

export async function fetchMyRSVP(
  signal?: AbortSignal,
): Promise<ApiResponse<RSVPInfo>> {
  return getRequest<RSVPInfo>("/applications/me/rsvp", "RSVP", signal);
}

/** Gives back a confirmed spot; only a super admin can reopen it. */
export async function withdrawMyRSVP(): Promise<ApiResponse<RSVPInfo>> {
  return postRequest<RSVPInfo>("/applications/me/rsvp/withdraw", {}, "RSVP");
}

export async function submitMyRSVP(
  payload: SubmitRSVPPayload,
): Promise<ApiResponse<RSVPInfo>> {
  return postRequest<RSVPInfo>("/applications/me/rsvp", payload, "RSVP");
}
