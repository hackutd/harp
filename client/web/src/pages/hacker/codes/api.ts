import { getRequest, postRequest } from "@/shared/lib/api";
import type { ApiResponse, ApplicationSchemaField } from "@/types";

export type CodeRequestStatus = "pending" | "approved" | "rejected";

/** One sponsor's code card as the hacker sees it. */
export interface CodePool {
  sponsor_id: string;
  sponsor_name: string;
  logo_url: string;
  /** One code for the whole team rather than one each. */
  per_team: boolean;
  /** A form goes to the organizers before a code is given. */
  needs_approval: boolean;
  title: string;
  description: string;
  link_url: string;
  schema: ApplicationSchemaField[];
  /** Whether any codes are left to give. */
  available: boolean;
  /** The hacker's code, or their team's for a per-team pool. */
  code: string | null;
  request: {
    id: string;
    status: CodeRequestStatus;
    note: string;
    created_at: string;
  } | null;
}

export interface CodesResponse {
  /** Empty until the hacker is checked in. */
  pools: CodePool[];
  checked_in: boolean;
  /** False until a super admin opens codes; nothing can be claimed yet. */
  open: boolean;
  /** Read-only super admin preview; no claims or requests are allowed. */
  preview: boolean;
}

export function fetchCodes(
  signal?: AbortSignal,
): Promise<ApiResponse<CodesResponse>> {
  return getRequest<CodesResponse>("/codes", "sponsor codes", signal);
}

export function claimCode(
  sponsorId: string,
): Promise<ApiResponse<CodesResponse>> {
  return postRequest<CodesResponse>(
    `/codes/${sponsorId}/claim`,
    undefined,
    "code",
  );
}

export function requestCode(
  sponsorId: string,
  responses: Record<string, unknown>,
): Promise<ApiResponse<CodesResponse>> {
  return postRequest<CodesResponse>(
    `/codes/${sponsorId}/requests`,
    { responses },
    "code request",
  );
}
