import { deleteRequest, getRequest, postRequest } from "@/shared/lib/api";
import type { ApiResponse } from "@/types";

export interface VapidPublicKeyResponse {
  public_key: string;
}

export interface SubscribePushPayload {
  endpoint: string;
  p256dh: string;
  auth: string;
  user_agent?: string;
}

export async function getVapidPublicKey(
  signal?: AbortSignal,
): Promise<ApiResponse<VapidPublicKeyResponse>> {
  return getRequest<VapidPublicKeyResponse>(
    "/notifications/vapid-public-key",
    "VAPID public key",
    signal,
  );
}

export async function subscribePush(
  payload: SubscribePushPayload,
  signal?: AbortSignal,
): Promise<ApiResponse<unknown>> {
  return postRequest<unknown>(
    "/notifications/subscribe",
    payload,
    "push subscription",
    signal,
  );
}

export async function unsubscribePush(
  endpoint: string,
  signal?: AbortSignal,
): Promise<ApiResponse<unknown>> {
  return deleteRequest<unknown>(
    "/notifications/subscribe",
    "push subscription",
    signal,
    { endpoint },
  );
}
