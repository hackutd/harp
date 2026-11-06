import { create } from "zustand";

import { getNotificationFeed } from "./api";
import { isUnseen } from "./utils";

interface NotificationsState {
  /** Feed items sent since the hacker last opened Notifications. */
  unread: number;
  load: (signal?: AbortSignal) => Promise<void>;
  clear: () => void;
}

export const useNotificationsStore = create<NotificationsState>((set) => ({
  unread: 0,
  load: async (signal) => {
    const res = await getNotificationFeed(signal);
    if (signal?.aborted || res.status !== 200 || !res.data) return;
    const { notifications, seen_at } = res.data;
    set({
      unread: (notifications ?? []).filter((n) => isUnseen(n, seen_at)).length,
    });
  },
  clear: () => set({ unread: 0 }),
}));
