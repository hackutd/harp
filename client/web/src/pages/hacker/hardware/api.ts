import { getRequest, postRequest } from "@/shared/lib/api";
import type { HardwareRequest } from "@/shared/lib/hardware";
import type { ApiResponse } from "@/types";

import type { CreateHardwareRequestPayload, HardwarePageData } from "./types";

export async function fetchHardwarePage(
  signal?: AbortSignal,
): Promise<ApiResponse<HardwarePageData>> {
  return getRequest<HardwarePageData>("/hardware", "hardware", signal);
}

export async function createHardwareRequest(
  payload: CreateHardwareRequestPayload,
): Promise<ApiResponse<{ request: HardwareRequest }>> {
  return postRequest<{ request: HardwareRequest }>(
    "/hardware/requests",
    payload,
    "hardware request",
  );
}

export async function cancelHardwareRequest(
  id: string,
): Promise<ApiResponse<{ request: HardwareRequest }>> {
  return postRequest<{ request: HardwareRequest }>(
    `/hardware/requests/${id}/cancel`,
    {},
    "hardware request",
  );
}
