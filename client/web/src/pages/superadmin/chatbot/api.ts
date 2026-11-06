import {
  deleteRequest,
  getRequest,
  postRequest,
  putRequest,
} from "@/shared/lib/api";
import type { ApiResponse } from "@/types";

import type {
  ChatBlockListResponse,
  ChatFact,
  ChatFactListResponse,
  ChatFactPayload,
  ChatHackerpack,
  ChatSettings,
  ChatSettingsUpdate,
  ChatStarter,
  ChatStarterListResponse,
  ChatStarterPayload,
} from "./types";

export async function fetchChatSettings(
  signal?: AbortSignal,
): Promise<ApiResponse<ChatSettings>> {
  return getRequest<ChatSettings>(
    "/superadmin/chat/settings",
    "chatbot settings",
    signal,
  );
}

export async function updateChatSettings(
  update: ChatSettingsUpdate,
): Promise<ApiResponse<ChatSettings>> {
  return putRequest<ChatSettings>(
    "/superadmin/chat/settings",
    update,
    "chatbot settings",
  );
}

export async function fetchChatFacts(
  signal?: AbortSignal,
): Promise<ApiResponse<ChatFactListResponse>> {
  return getRequest<ChatFactListResponse>(
    "/superadmin/chat/facts",
    "chatbot facts",
    signal,
  );
}

export async function createChatFact(
  payload: ChatFactPayload,
): Promise<ApiResponse<ChatFact>> {
  return postRequest<ChatFact>("/superadmin/chat/facts", payload, "fact");
}

export async function updateChatFact(
  id: string,
  payload: ChatFactPayload,
): Promise<ApiResponse<ChatFact>> {
  return putRequest<ChatFact>(`/superadmin/chat/facts/${id}`, payload, "fact");
}

export async function deleteChatFact(
  id: string,
): Promise<ApiResponse<unknown>> {
  return deleteRequest<unknown>(`/superadmin/chat/facts/${id}`, "fact");
}

export async function fetchChatStarters(
  signal?: AbortSignal,
): Promise<ApiResponse<ChatStarterListResponse>> {
  return getRequest<ChatStarterListResponse>(
    "/superadmin/chat/starters",
    "starter questions",
    signal,
  );
}

export async function createChatStarter(
  payload: ChatStarterPayload,
): Promise<ApiResponse<ChatStarter>> {
  return postRequest<ChatStarter>(
    "/superadmin/chat/starters",
    payload,
    "starter question",
  );
}

export async function updateChatStarter(
  id: string,
  payload: ChatStarterPayload,
): Promise<ApiResponse<ChatStarter>> {
  return putRequest<ChatStarter>(
    `/superadmin/chat/starters/${id}`,
    payload,
    "starter question",
  );
}

export async function deleteChatStarter(
  id: string,
): Promise<ApiResponse<unknown>> {
  return deleteRequest<unknown>(
    `/superadmin/chat/starters/${id}`,
    "starter question",
  );
}

export async function fetchChatBlocks(
  signal?: AbortSignal,
): Promise<ApiResponse<ChatBlockListResponse>> {
  return getRequest<ChatBlockListResponse>(
    "/superadmin/chat/blocks",
    "blocked accounts",
    signal,
  );
}

export async function deleteChatBlock(
  userId: string,
): Promise<ApiResponse<unknown>> {
  return deleteRequest<unknown>(
    `/superadmin/chat/blocks/${userId}`,
    "chat block",
  );
}

export async function fetchChatHackerpack(
  signal?: AbortSignal,
): Promise<ApiResponse<ChatHackerpack>> {
  return getRequest<ChatHackerpack>(
    "/superadmin/chat/hackerpack",
    "hackerpack",
    signal,
  );
}

export async function refreshChatHackerpack(): Promise<
  ApiResponse<ChatHackerpack>
> {
  return postRequest<ChatHackerpack>(
    "/superadmin/chat/hackerpack/refresh",
    {},
    "hackerpack",
  );
}

export async function updateChatHackerpackUrl(
  url: string,
): Promise<ApiResponse<ChatHackerpack>> {
  return putRequest<ChatHackerpack>(
    "/superadmin/chat/hackerpack",
    { url },
    "hackerpack link",
  );
}
