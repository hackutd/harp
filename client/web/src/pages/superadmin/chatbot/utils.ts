// Mirror the server's limits (cmd/api/chat_settings.go).
export const MAX_FACT_LENGTH = 1000;
export const MAX_REQUESTS_PER_HOUR = 100;
export const MAX_STARTERS = 2;
export const MAX_STARTER_QUESTION_LENGTH = 120;
export const MAX_STARTER_ANSWER_LENGTH = 2000;

import type { ChatHackerpack } from "./types";

/** One line saying whether hackers can use the assistant right now. */
export function assistantStatus(
  enabled: boolean,
  requestsPerHour: number,
  configured: boolean,
): string {
  if (!configured) {
    return "Off: the server has no Gemini API key or model set, so hackers don't see the assistant.";
  }
  if (!enabled) {
    return "Off: switched off here, so hackers don't see the assistant.";
  }
  if (requestsPerHour === 0) {
    return "Off: hackers don't see the assistant.";
  }
  return `On: each person can ask ${requestsPerHour} ${
    requestsPerHour === 1 ? "question" : "questions"
  } per hour.`;
}

/** "Until 3:42 AM" today, "Until Sat 3:42 AM" another day. */
export function blockedUntilLabel(blockedUntil: string, now: number): string {
  const at = new Date(blockedUntil);
  const sameDay = at.toDateString() === new Date(now).toDateString();
  return `Until ${new Intl.DateTimeFormat("en-US", {
    ...(sameDay ? {} : { weekday: "short" }),
    hour: "numeric",
    minute: "2-digit",
  }).format(at)}`;
}

/** "Read Nov 6, 4:12 PM · 25 pages · 41,203 characters", or why not. */
export function hackerpackSummary(hackerpack: ChatHackerpack | null): string {
  if (!hackerpack?.refreshed_at) {
    return "Not read yet: the assistant only knows the facts below.";
  }
  const when = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(hackerpack.refreshed_at));
  const pages = hackerpack.pages.length;
  return `Read ${when} · ${pages} ${pages === 1 ? "page" : "pages"} · ${hackerpack.total_chars.toLocaleString("en-US")} characters`;
}

/** The saved link changed since the copy the assistant reads was taken. */
export function hackerpackIsStale(hackerpack: ChatHackerpack | null): boolean {
  return !!hackerpack?.refreshed_at && hackerpack.url !== hackerpack.source_url;
}
