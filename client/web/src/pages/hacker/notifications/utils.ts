import type { NotificationFeedItem } from "@/types";

/** Schedule reminders open their event on the hacker schedule; others use their own URL. */
export function notificationHref(item: NotificationFeedItem): string | null {
  if (item.schedule_id) {
    return `/app/schedule?event=${encodeURIComponent(item.schedule_id)}`;
  }
  return item.url;
}

/** Sent after the user last opened Notifications (or they never have). */
export function isUnseen(
  item: NotificationFeedItem,
  seenAt: string | null,
): boolean {
  if (!seenAt) return true;
  if (!item.sent_at) return false;
  return Date.parse(item.sent_at) > Date.parse(seenAt);
}
