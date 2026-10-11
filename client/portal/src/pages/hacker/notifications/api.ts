import { getRequest, postRequest } from "@/shared/lib/api";
import type { ApiResponse, NotificationFeedItem } from "@/types";

export interface NotificationFeedResponse {
  notifications: NotificationFeedItem[];
  /** When the user last opened Notifications; null if never. */
  seen_at: string | null;
}

export async function getNotificationFeed(
  signal?: AbortSignal,
): Promise<ApiResponse<NotificationFeedResponse>> {
  return getRequest<NotificationFeedResponse>(
    "/notifications/feed",
    "notifications",
    signal,
  );
}

export async function markNotificationsSeen(): Promise<ApiResponse<void>> {
  return postRequest<void>("/notifications/seen", null, "notifications");
}
