import type { UserRole } from "@/types";

export interface ScheduledNotification {
  id: string;
  title: string;
  body: string;
  url: string | null;
  target_role: UserRole | null;
  /** Set when only hackers in this meal group get it; target_role is then "hacker". */
  target_meal_group: string | null;
  scheduled_at: string;
  sent_at: string | null;
  recipient_count: number;
  schedule_id: string | null;
  /** A revocable delivery lease held by the dispatcher, not a delivery record. */
  claimed_at: string | null;
  attempts: number;
  /** Terminal: the dispatcher gave up. `last_error` says why. */
  failed_at: string | null;
  last_error: string | null;
  /** Null once the author's account is deleted. */
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ScheduledNotificationPayload {
  title: string;
  body: string;
  url: string | null;
  target_role: UserRole | null;
  target_meal_group: string | null;
  scheduled_at: string;
}

export interface ScheduledNotificationListResponse {
  notifications: ScheduledNotification[];
}

export interface GenerateScheduleNotificationsPayload {
  lead_minutes: number;
  target_role: UserRole | null;
}

export interface ScheduleNotificationGenerationResult {
  created: number;
  skipped: number;
}

export interface DelayScheduledNotificationsResult {
  delayed: number;
  skipped: number;
}

export interface ScheduleEventItem {
  id: string;
  event_name: string;
  description: string;
  start_time: string;
  end_time: string;
  location: string;
  tags: string[];
}

export interface ScheduleListResponse {
  schedule: ScheduleEventItem[];
}

export interface MealGroupsResponse {
  groups: string[];
}

export interface MealGroupStatsResponse {
  stats: Record<string, number>;
}

/** A configured meal group and how many hackers are assigned to it. */
export interface MealGroupOption {
  name: string;
  count: number;
}
