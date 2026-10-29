import {
  deleteRequest,
  getRequest,
  postRequest,
  putRequest,
} from "@/shared/lib/api";
import type { HardwareItem, HardwareRequest } from "@/shared/lib/hardware";
import type { ApiResponse, ApplicationSchemaField } from "@/types";

import type {
  CheckoutPayload,
  HardwareFilter,
  HardwareItemPayload,
  HardwareLine,
  HardwareRequestList,
  ReturnPayload,
} from "./types";

type ItemResponse = ApiResponse<{ item: HardwareItem }>;
type RequestResponse = ApiResponse<{ request: HardwareRequest }>;

export async function fetchHardwareItems(
  signal?: AbortSignal,
): Promise<ApiResponse<{ items: HardwareItem[] }>> {
  return getRequest("/admin/hardware/items", "hardware", signal);
}

export async function createHardwareItem(
  payload: HardwareItemPayload,
): Promise<ItemResponse> {
  return postRequest("/admin/hardware/items", payload, "hardware item");
}

export async function updateHardwareItem(
  id: string,
  payload: HardwareItemPayload,
): Promise<ItemResponse> {
  return putRequest(`/admin/hardware/items/${id}`, payload, "hardware item");
}

export async function deleteHardwareItem(
  id: string,
): Promise<ApiResponse<null>> {
  return deleteRequest(`/admin/hardware/items/${id}`, "hardware item");
}

export async function uploadHardwarePhoto(
  id: string,
  logo_data: string,
  content_type: string,
): Promise<ItemResponse> {
  return putRequest(
    `/admin/hardware/items/${id}/photo`,
    { logo_data, content_type },
    "photo",
  );
}

export async function deleteHardwarePhoto(id: string): Promise<ItemResponse> {
  return deleteRequest(`/admin/hardware/items/${id}/photo`, "photo");
}

export async function fetchHardwareRequests(
  status: HardwareFilter,
  q: string,
  signal?: AbortSignal,
): Promise<ApiResponse<HardwareRequestList>> {
  const qs = new URLSearchParams({ status });
  if (q.trim()) qs.set("q", q.trim());
  return getRequest(
    `/admin/hardware/requests?${qs}`,
    "hardware requests",
    signal,
  );
}

export async function approveHardwareRequest(
  id: string,
  items: HardwareLine[],
  note: string,
): Promise<RequestResponse> {
  return postRequest(
    `/admin/hardware/requests/${id}/approve`,
    // The email says when to pick up, in the desk's own time.
    { items, note, utc_offset_minutes: -new Date().getTimezoneOffset() },
    "approval",
  );
}

export async function rejectHardwareRequest(
  id: string,
  note: string,
): Promise<RequestResponse> {
  return postRequest(
    `/admin/hardware/requests/${id}/reject`,
    { note },
    "rejection",
  );
}

export async function checkoutHardwareRequest(
  id: string,
  payload: CheckoutPayload,
): Promise<RequestResponse> {
  return postRequest(
    `/admin/hardware/requests/${id}/checkout`,
    payload,
    "checkout",
  );
}

export async function returnHardwareRequest(
  id: string,
  payload: ReturnPayload,
): Promise<RequestResponse> {
  return postRequest(
    `/admin/hardware/requests/${id}/return`,
    payload,
    "return",
  );
}

export async function fetchHardwareRequestSchema(
  signal?: AbortSignal,
): Promise<ApiResponse<{ fields: ApplicationSchemaField[] }>> {
  return getRequest(
    "/superadmin/settings/hardware-request-schema",
    "hardware request form",
    signal,
  );
}

export async function saveHardwareRequestSchema(
  fields: ApplicationSchemaField[],
): Promise<ApiResponse<{ fields: ApplicationSchemaField[] }>> {
  return putRequest(
    "/superadmin/settings/hardware-request-schema",
    { fields },
    "hardware request form",
  );
}

export async function setHardwareRequestsOpen(
  enabled: boolean,
): Promise<ApiResponse<{ enabled: boolean }>> {
  return putRequest(
    "/superadmin/settings/hardware-requests-enabled",
    { enabled },
    "hardware requests",
  );
}
