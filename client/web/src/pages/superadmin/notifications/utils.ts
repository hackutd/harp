import type { UserRole } from "@/types";

import type {
  MealGroupOption,
  ScheduledNotification,
  ScheduledNotificationPayload,
} from "./types";

export const DEFAULT_SCHEDULE_LEAD_MS = 5 * 60 * 1000;
export const MIN_SCHEDULE_LEAD_MS = 60 * 1000;

/** Select value for "everyone". Meal groups are encoded as `meal:<name>`. */
export const TARGET_ALL = "__all";
const MEAL_TARGET_PREFIX = "meal:";

type NotificationTarget = Pick<
  ScheduledNotificationPayload,
  "target_role" | "target_meal_group"
>;

/** Encodes a notification's audience as one target-select value. */
export function encodeNotificationTarget(
  target: NotificationTarget | null,
): string {
  if (target?.target_meal_group) {
    return MEAL_TARGET_PREFIX + target.target_meal_group;
  }
  return target?.target_role ?? TARGET_ALL;
}

/** Splits a target-select value back into the payload's audience fields. */
export function decodeNotificationTarget(value: string): NotificationTarget {
  if (value.startsWith(MEAL_TARGET_PREFIX)) {
    return {
      target_role: "hacker",
      target_meal_group: value.slice(MEAL_TARGET_PREFIX.length),
    };
  }
  return {
    target_role: value === TARGET_ALL ? null : (value as UserRole),
    target_meal_group: null,
  };
}

export function formatNotificationTarget(target: NotificationTarget): string {
  if (target.target_meal_group) {
    return `Meal group ${target.target_meal_group}`;
  }
  const role = target.target_role;
  if (!role) return "All users";
  if (role === "super_admin") return "Super Admins";
  return role.charAt(0).toUpperCase() + role.slice(1) + "s";
}

/** Pairs each configured group, in its configured order, with its member count. */
export function buildMealGroupOptions(
  groups: string[],
  stats: Record<string, number>,
): MealGroupOption[] {
  return groups.map((name) => ({ name, count: stats[name] ?? 0 }));
}

export function sortScheduledNotifications(
  notifications: ScheduledNotification[],
): ScheduledNotification[] {
  return [...notifications].sort(
    (a, b) =>
      new Date(b.scheduled_at).getTime() - new Date(a.scheduled_at).getTime(),
  );
}

function roundUpToMinute(date: Date): Date {
  const rounded = new Date(date);
  if (rounded.getSeconds() > 0 || rounded.getMilliseconds() > 0) {
    rounded.setMinutes(rounded.getMinutes() + 1, 0, 0);
  }
  return rounded;
}

export function toLocalInputValue(iso: string): string {
  const d = new Date(iso);
  const tzOffsetMs = d.getTimezoneOffset() * 60_000;
  const local = new Date(d.getTime() - tzOffsetMs);
  return local.toISOString().slice(0, 16);
}

export function defaultScheduledLocal(): string {
  return toLocalInputValue(
    roundUpToMinute(
      new Date(Date.now() + DEFAULT_SCHEDULE_LEAD_MS),
    ).toISOString(),
  );
}

export function minimumScheduledLocal(): string {
  return toLocalInputValue(
    roundUpToMinute(new Date(Date.now() + MIN_SCHEDULE_LEAD_MS)).toISOString(),
  );
}

export function getScheduledAtError(value: string): string | null {
  if (!value) return "Choose a scheduled time.";

  const scheduled = new Date(value);
  if (Number.isNaN(scheduled.getTime())) {
    return "Choose a valid scheduled time.";
  }

  if (scheduled.getTime() < Date.now() + MIN_SCHEDULE_LEAD_MS) {
    return "Schedule at least 1 minute in the future.";
  }

  return null;
}

export function normalizeNotificationUrlInput(value: string): {
  error: string | null;
  url: string | null;
} {
  const trimmed = value.trim();
  if (!trimmed) return { error: null, url: null };

  if (trimmed.includes("\\")) {
    return {
      error: "Enter a same-origin path like /app.",
      url: null,
    };
  }

  if (trimmed.startsWith("//")) {
    return {
      error: "Enter a same-origin path like /app.",
      url: null,
    };
  }

  const isPath = trimmed.startsWith("/");
  const isAbsoluteHttp = /^https?:\/\//i.test(trimmed);
  if (!isPath && !isAbsoluteHttp) {
    return {
      error: "Enter a path starting with / or a same-origin URL.",
      url: null,
    };
  }

  try {
    const parsed = new URL(trimmed, window.location.origin);
    if (parsed.origin !== window.location.origin) {
      return {
        error: "Notification links must stay inside this portal.",
        url: null,
      };
    }

    return {
      error: null,
      url: `${parsed.pathname}${parsed.search}${parsed.hash}`,
    };
  } catch {
    return {
      error: "Enter a valid same-origin path.",
      url: null,
    };
  }
}
