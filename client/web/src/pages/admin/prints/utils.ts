import { BADGE_COLORS } from "@/shared/lib/badge-colors";
import {
  finishAt,
  type PrintJob,
  type PrintJobStatus,
} from "@/shared/lib/prints";

import type { PrintAction } from "./types";

export const STATUS_BADGES: Record<PrintJobStatus, string> = {
  pending: BADGE_COLORS.blue,
  changes_requested: BADGE_COLORS.orange,
  rejected: BADGE_COLORS.red,
  cancelled: BADGE_COLORS.neutral,
  queued: BADGE_COLORS.purple,
  printing: BADGE_COLORS.blue,
  ready: BADGE_COLORS.green,
  picked_up: BADGE_COLORS.neutral,
};

/** What the desk can do with a job where it stands, most likely first. */
export function actionsFor(status: PrintJobStatus): PrintAction[] {
  switch (status) {
    case "pending":
      return ["approve", "changes", "reject"];
    case "changes_requested":
      return ["reject"];
    case "queued":
      return ["start", "changes", "reject"];
    case "printing":
      return ["done", "retry", "changes"];
    case "ready":
      return ["pickup"];
    default:
      return [];
  }
}

/** How far through its estimate a running print is, 0 to 100. */
export function printProgress(job: PrintJob, now: number = Date.now()): number {
  const done = finishAt(job);
  if (!done || !job.started_at) return 0;
  const start = new Date(job.started_at).getTime();
  const span = done.getTime() - start;
  if (span <= 0) return 100;
  return Math.min(100, Math.max(0, ((now - start) / span) * 100));
}

/** A running print past its estimate. */
export function isRunningOver(
  job: PrintJob,
  now: number = Date.now(),
): boolean {
  const done = finishAt(job);
  return job.status === "printing" && !!done && now > done.getTime();
}
