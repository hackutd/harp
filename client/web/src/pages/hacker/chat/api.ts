import { getRequest, postRequest } from "@/shared/lib/api";
import type { ApiResponse } from "@/types";

import type { ChatRequest, ChatResponse, ChatStatus } from "./types";

export async function sendChat(
  body: ChatRequest,
): Promise<ApiResponse<ChatResponse>> {
  return postRequest<ChatResponse>("/chat", body, "chat message");
}

export async function fetchChatStatus(): Promise<ApiResponse<ChatStatus>> {
  return getRequest<ChatStatus>("/chat/status", "assistant status");
}
