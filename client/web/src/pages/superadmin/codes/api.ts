import {
  deleteRequest,
  getRequest,
  postRequest,
  putRequest,
} from "@/shared/lib/api";
import type { ApiResponse, ApplicationSchemaField } from "@/types";

export interface CodePoolPayload {
  sponsor_id: string;
  /** One code per team rather than per hacker. */
  per_team: boolean;
  /** Hackers send the request form and organizers approve. */
  needs_approval: boolean;
  title: string;
  description: string;
  link_url: string;
}

export interface CodePool extends CodePoolPayload {
  sponsor_name: string;
  logo_url: string;
  request_schema: ApplicationSchemaField[];
  total: number;
  claimed: number;
  created_at: string;
  updated_at: string;
}

export function fetchCodePools(
  signal?: AbortSignal,
): Promise<ApiResponse<{ pools: CodePool[] }>> {
  return getRequest("/superadmin/code-pools", "code pools", signal);
}

export function createCodePool(
  pool: CodePoolPayload,
): Promise<ApiResponse<{ pool: CodePool }>> {
  return postRequest("/superadmin/code-pools", pool, "code pool");
}

export function updateCodePool(
  pool: CodePoolPayload,
): Promise<ApiResponse<{ pool: CodePool }>> {
  return putRequest(
    `/superadmin/code-pools/${pool.sponsor_id}`,
    pool,
    "code pool",
  );
}

export function deleteCodePool(sponsorId: string): Promise<ApiResponse<null>> {
  return deleteRequest(`/superadmin/code-pools/${sponsorId}`, "code pool");
}

export function importCodes(
  sponsorId: string,
  codes: string[],
): Promise<ApiResponse<{ added: number; skipped: number }>> {
  return postRequest(
    `/superadmin/code-pools/${sponsorId}/codes`,
    { codes },
    "codes",
  );
}

export function fetchPoolSchema(sponsorId: string) {
  return (signal?: AbortSignal) =>
    getRequest<{ fields: ApplicationSchemaField[] }>(
      `/superadmin/code-pools/${sponsorId}/schema`,
      "request form",
      signal,
    );
}

export function savePoolSchema(sponsorId: string) {
  return (fields: ApplicationSchemaField[]) =>
    putRequest<{ fields: ApplicationSchemaField[] }>(
      `/superadmin/code-pools/${sponsorId}/schema`,
      { fields },
      "request form",
    );
}

export function fetchCodesEnabled(
  signal?: AbortSignal,
): Promise<ApiResponse<{ enabled: boolean }>> {
  return getRequest(
    "/superadmin/settings/codes-enabled",
    "sponsor codes setting",
    signal,
  );
}

export function setCodesEnabled(
  enabled: boolean,
): Promise<ApiResponse<{ enabled: boolean }>> {
  return putRequest(
    "/superadmin/settings/codes-enabled",
    { enabled },
    "sponsor codes setting",
  );
}
