import { getRequest } from "@/shared/lib/api";
import type { ApiResponse } from "@/types";

import type { LegalConfig, SharedTicket } from "./types";

/**
 * Fetches the operator's policy links. Unauthenticated — the login page needs
 * these before anyone has a session. Either field may be an empty string,
 * meaning the operator has not published that document.
 */
export async function fetchLegalConfig(
  signal?: AbortSignal,
): Promise<ApiResponse<LegalConfig>> {
  return getRequest<LegalConfig>("/legal", "legal links", signal);
}

/**
 * The public page a shared ticket link lands on. Unauthenticated; 404 unless
 * the hacker's acceptance is released.
 */
export async function fetchSharedTicket(
  id: string,
  signal?: AbortSignal,
): Promise<ApiResponse<SharedTicket>> {
  return getRequest<SharedTicket>(
    `/tickets/${encodeURIComponent(id)}`,
    "shared ticket",
    signal,
  );
}
