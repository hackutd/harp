import { beforeEach, describe, expect, it, vi } from "vitest";

import type { NotificationFeedItem } from "@/types";

import { getNotificationFeed } from "./api";
import { useNotificationsStore } from "./store";

vi.mock("./api", () => ({ getNotificationFeed: vi.fn() }));

const sent = (sent_at: string | null) =>
  ({ id: sent_at ?? "unsent", sent_at }) as NotificationFeedItem;

beforeEach(() => useNotificationsStore.setState({ unread: 0 }));

describe("useNotificationsStore", () => {
  it("counts only what was sent after the last visit", async () => {
    vi.mocked(getNotificationFeed).mockResolvedValue({
      status: 200,
      data: {
        notifications: [
          sent("2026-11-05T12:00:00Z"),
          sent("2026-11-05T10:00:00Z"),
          sent(null),
        ],
        seen_at: "2026-11-05T11:00:00Z",
      },
    });

    await useNotificationsStore.getState().load();

    expect(useNotificationsStore.getState().unread).toBe(1);
  });

  it("keeps the count when the feed fails, and clears on a visit", async () => {
    useNotificationsStore.setState({ unread: 3 });
    vi.mocked(getNotificationFeed).mockResolvedValue({
      status: 500,
      error: "down",
    });

    await useNotificationsStore.getState().load();
    expect(useNotificationsStore.getState().unread).toBe(3);

    useNotificationsStore.getState().clear();
    expect(useNotificationsStore.getState().unread).toBe(0);
  });
});
