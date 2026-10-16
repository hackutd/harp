import { describe, expect, it } from "vitest";

import type { NotificationFeedItem } from "@/types";

import { isUnseen, notificationHref } from "./utils";

function item(overrides: Partial<NotificationFeedItem>): NotificationFeedItem {
  return {
    id: "n-1",
    title: "Doors open",
    body: "Head to check-in",
    url: null,
    target_role: null,
    scheduled_at: "2026-10-11T12:00:00Z",
    sent_at: "2026-10-11T12:00:00Z",
    recipient_count: 0,
    schedule_id: null,
    claimed_at: null,
    attempts: 1,
    failed_at: null,
    last_error: null,
    ...overrides,
  } as NotificationFeedItem;
}

describe("notificationHref", () => {
  it("links schedule reminders to their event, ignoring the stored url", () => {
    expect(
      notificationHref(item({ schedule_id: "ev-1", url: "/schedule" })),
    ).toBe("/app/schedule?event=ev-1");
  });

  it("falls back to the notification's own url", () => {
    expect(notificationHref(item({ url: "/app/faq" }))).toBe("/app/faq");
    expect(notificationHref(item({}))).toBeNull();
  });
});

describe("isUnseen", () => {
  it("treats everything as unseen when the user never opened notifications", () => {
    expect(isUnseen(item({}), null)).toBe(true);
  });

  it("compares sent time against the last seen time", () => {
    expect(isUnseen(item({}), "2026-10-11T11:59:59Z")).toBe(true);
    expect(isUnseen(item({}), "2026-10-11T12:00:00Z")).toBe(false);
    expect(isUnseen(item({}), "2026-10-11T13:00:00Z")).toBe(false);
  });
});
