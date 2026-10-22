import {
  deleteRequest,
  getRequest,
  postRequest,
  putRequest,
} from "@/shared/lib/api";
import type { ApiResponse, ScheduleTag } from "@/types";

export interface CreateSchedulePayload {
  event_name: string;
  description: string;
  start_time: string;
  end_time: string;
  location: string;
  tags: string[];
}

export interface ScheduleResponseItem {
  id: string;
  event_name: string;
  description: string;
  start_time: string;
  end_time: string;
  location: string;
  tags: string[];
  created_at: string;
  updated_at: string;
}

export interface ScheduleItemResponse {
  schedule: ScheduleResponseItem;
}

export interface ScheduleListResponse {
  schedule: ScheduleResponseItem[];
}

export interface HackathonDateRangeResponse {
  start_date: string | null;
  end_date: string | null;
  configured: boolean;
}

export async function createScheduleItem(
  payload: CreateSchedulePayload,
  signal?: AbortSignal,
): Promise<ApiResponse<ScheduleItemResponse>> {
  return postRequest<ScheduleItemResponse>(
    "/admin/schedule",
    payload,
    "schedule item",
    signal,
  );
}

export async function updateScheduleItem(
  id: string,
  payload: CreateSchedulePayload,
  signal?: AbortSignal,
): Promise<ApiResponse<ScheduleItemResponse>> {
  return putRequest<ScheduleItemResponse>(
    `/admin/schedule/${id}`,
    payload,
    "schedule item",
    signal,
  );
}

export async function deleteScheduleItem(
  id: string,
  signal?: AbortSignal,
): Promise<ApiResponse<unknown>> {
  return deleteRequest<unknown>(
    `/admin/schedule/${id}`,
    "schedule item",
    signal,
  );
}

export async function fetchScheduleItems(
  signal?: AbortSignal,
): Promise<ApiResponse<ScheduleListResponse>> {
  return getRequest<ScheduleListResponse>(
    "/admin/schedule",
    "schedule",
    signal,
  );
}

export async function fetchScheduleEditPermission(
  signal?: AbortSignal,
): Promise<ApiResponse<{ enabled: boolean }>> {
  return getRequest<{ enabled: boolean }>(
    "/admin/schedule/edit-permission",
    "schedule edit permission",
    signal,
  );
}

export async function fetchScheduleDateRange(
  signal?: AbortSignal,
): Promise<ApiResponse<HackathonDateRangeResponse>> {
  return getRequest<HackathonDateRangeResponse>(
    "/admin/schedule/date-range",
    "schedule date range",
    signal,
  );
}

export interface ScheduleTagPayload {
  name: string;
  color: string;
}

// Shared with the hacker page: any signed-in role can read the tags.
export async function fetchScheduleTags(
  signal?: AbortSignal,
): Promise<ApiResponse<{ tags: ScheduleTag[] }>> {
  return getRequest<{ tags: ScheduleTag[] }>(
    "/schedule/tags",
    "schedule tags",
    signal,
  );
}

export async function createScheduleTag(
  payload: ScheduleTagPayload,
): Promise<ApiResponse<{ tag: ScheduleTag }>> {
  return postRequest<{ tag: ScheduleTag }>(
    "/admin/schedule/tags",
    payload,
    "schedule tag",
  );
}

export async function updateScheduleTag(
  id: string,
  payload: ScheduleTagPayload,
): Promise<ApiResponse<{ tag: ScheduleTag }>> {
  return putRequest<{ tag: ScheduleTag }>(
    `/admin/schedule/tags/${id}`,
    payload,
    "schedule tag",
  );
}

export async function deleteScheduleTag(
  id: string,
): Promise<ApiResponse<unknown>> {
  return deleteRequest<unknown>(`/admin/schedule/tags/${id}`, "schedule tag");
}
