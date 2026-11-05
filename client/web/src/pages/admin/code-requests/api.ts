import { getRequest, postRequest } from "@/shared/lib/api";
import type { HardwareRequestMember } from "@/shared/lib/hardware";
import type { ApiResponse, ApplicationSchemaField } from "@/types";

export type CodeRequestStatus = "pending" | "approved" | "rejected";
export type CodeRequestFilter = CodeRequestStatus | "all";

export interface CodeRequest {
  id: string;
  sponsor_id: string;
  sponsor_name: string;
  team_id: string | null;
  team_name: string | null;
  requester_id: string | null;
  status: CodeRequestStatus;
  responses: Record<string, unknown>;
  note: string;
  decided_by_email?: string;
  decided_at: string | null;
  /** Super admins only. */
  code?: string;
  created_at: string;
  updated_at: string;
  /** Who was on the team when it was sent, the requester first. */
  members: HardwareRequestMember[];
  /** Members who were on another request to the same sponsor. */
  repeat_emails: string[];
}

export interface CodeRequestPool {
  sponsor_id: string;
  sponsor_name: string;
  schema: ApplicationSchemaField[];
  total: number;
  claimed: number;
}

export interface CodeRequestsResponse {
  requests: CodeRequest[];
  counts: Record<CodeRequestStatus, number>;
  pools: CodeRequestPool[];
}

export function fetchCodeRequests(
  status: CodeRequestFilter,
  q: string,
  signal?: AbortSignal,
): Promise<ApiResponse<CodeRequestsResponse>> {
  const params = new URLSearchParams({ status });
  if (q) params.set("q", q);
  return getRequest<CodeRequestsResponse>(
    `/admin/code-requests?${params}`,
    "code requests",
    signal,
  );
}

export function decideCodeRequest(
  id: string,
  action: "approve" | "reject",
  note: string,
): Promise<ApiResponse<{ request: CodeRequest }>> {
  return postRequest<{ request: CodeRequest }>(
    `/admin/code-requests/${id}/${action}`,
    { note },
    "decision",
  );
}
