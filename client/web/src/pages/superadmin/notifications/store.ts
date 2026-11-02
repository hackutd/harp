import { toast } from "sonner";
import { create } from "zustand";

import { errorAlert } from "@/shared/lib/api";

import {
  createScheduledNotification,
  delayScheduledNotifications,
  deleteScheduledNotification,
  fetchMealGroups,
  fetchMealGroupStats,
  fetchScheduledNotifications,
  generateNotificationsFromSchedule,
  updateScheduledNotification,
} from "./api";
import type {
  GenerateScheduleNotificationsPayload,
  MealGroupOption,
  ScheduledNotification,
  ScheduledNotificationPayload,
} from "./types";
import { buildMealGroupOptions, sortScheduledNotifications } from "./utils";

interface FetchNotificationsOptions {
  signal?: AbortSignal;
  silent?: boolean;
}

interface NotificationsState {
  notifications: ScheduledNotification[];
  mealGroups: MealGroupOption[];
  loading: boolean;
  saving: boolean;

  fetch: (options?: FetchNotificationsOptions) => Promise<void>;
  fetchMealGroups: (signal?: AbortSignal) => Promise<void>;
  create: (payload: ScheduledNotificationPayload) => Promise<boolean>;
  update: (
    id: string,
    payload: ScheduledNotificationPayload,
  ) => Promise<boolean>;
  remove: (id: string) => Promise<boolean>;
  delay: (ids: string[], minutes: number) => Promise<boolean>;
  generateFromSchedule: (
    payload: GenerateScheduleNotificationsPayload,
  ) => Promise<boolean>;
}

let fetchSeq = 0;

export const useNotificationsStore = create<NotificationsState>((set, get) => ({
  notifications: [],
  mealGroups: [],
  loading: false,
  saving: false,

  fetchMealGroups: async (signal) => {
    const [groupsRes, statsRes] = await Promise.all([
      fetchMealGroups(signal),
      fetchMealGroupStats(signal),
    ]);
    if (signal?.aborted) return;

    if (groupsRes.status !== 200 || !groupsRes.data) {
      if (groupsRes.status !== 0) {
        errorAlert(groupsRes, "Failed to load meal groups");
      }
      return;
    }
    // Counts are a nicety: without them the groups are still targetable.
    const stats =
      statsRes.status === 200 && statsRes.data ? statsRes.data.stats : {};
    set({ mealGroups: buildMealGroupOptions(groupsRes.data.groups, stats) });
  },

  fetch: async (options = {}) => {
    const { signal, silent = false } = options;
    const requestId = ++fetchSeq;

    if (!silent) {
      set({ loading: true });
    }

    const res = await fetchScheduledNotifications(signal);
    const isLatest = requestId === fetchSeq;

    if (signal?.aborted) {
      if (!silent) set({ loading: false });
      return;
    }

    if (!isLatest) {
      if (!silent) set({ loading: false });
      return;
    }

    if (res.status === 200 && res.data) {
      set({
        notifications: sortScheduledNotifications(res.data.notifications),
        loading: false,
      });
    } else {
      if (!silent) {
        set({ loading: false });
        if (res.status !== 0) errorAlert(res, "Failed to load notifications");
      }
    }
  },

  create: async (payload) => {
    set({ saving: true });
    const res = await createScheduledNotification(payload);
    if (res.status === 201 && res.data) {
      const created = res.data;
      set((state) => ({
        notifications: sortScheduledNotifications([
          created,
          ...state.notifications,
        ]),
        saving: false,
      }));
      toast.success("Notification scheduled");
      return true;
    }
    set({ saving: false });
    errorAlert(res, "Failed to schedule notification");
    return false;
  },

  update: async (id, payload) => {
    set({ saving: true });
    const res = await updateScheduledNotification(id, payload);
    if (res.status === 200 && res.data) {
      const updated = res.data;
      set((state) => ({
        notifications: sortScheduledNotifications(
          state.notifications.map((n) => (n.id === id ? updated : n)),
        ),
        saving: false,
      }));
      toast.success("Notification updated");
      return true;
    }
    set({ saving: false });
    errorAlert(res, "Failed to update notification");
    if (res.status === 409) {
      await get().fetch({ silent: true });
    }
    return false;
  },

  remove: async (id) => {
    set({ saving: true });
    const res = await deleteScheduledNotification(id);
    if (res.status === 204) {
      set((state) => ({
        notifications: state.notifications.filter((n) => n.id !== id),
        saving: false,
      }));
      toast.success("Notification deleted");
      return true;
    }
    set({ saving: false });
    errorAlert(res, "Failed to delete notification");
    if (res.status === 409) {
      await get().fetch({ silent: true });
    }
    return false;
  },

  delay: async (ids, minutes) => {
    set({ saving: true });
    const res = await delayScheduledNotifications(ids, minutes);
    if (res.status === 200 && res.data) {
      const { delayed, skipped } = res.data;
      await get().fetch({ silent: true });
      set({ saving: false });
      const note = skipped > 0 ? ` (${skipped} already sent or sending)` : "";
      if (delayed === 0) {
        toast.info(`Nothing pushed back${note}`);
      } else {
        toast.success(
          `Pushed back ${delayed} notification${delayed === 1 ? "" : "s"} by ${minutes} min${note}`,
        );
      }
      return true;
    }
    set({ saving: false });
    errorAlert(res, "Failed to push back notifications");
    return false;
  },

  generateFromSchedule: async (payload) => {
    set({ saving: true });
    const res = await generateNotificationsFromSchedule(payload);
    if (res.status === 201 && res.data) {
      const { created, skipped } = res.data;
      await get().fetch({ silent: true });
      set({ saving: false });
      if (created === 0) {
        toast.info(
          skipped > 0
            ? "No reminders added — all events are too soon or already started."
            : "No reminders added — the schedule is empty.",
        );
      } else {
        toast.success(
          `Scheduled ${created} reminder${created === 1 ? "" : "s"}` +
            (skipped > 0 ? ` (${skipped} skipped)` : ""),
        );
      }
      return true;
    }
    set({ saving: false });
    errorAlert(res, "Failed to generate reminders");
    return false;
  },
}));
