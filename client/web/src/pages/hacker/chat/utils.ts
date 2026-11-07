/** True while the reset time is known and still ahead of `now`. */
function resetPending(resetAt: string | null, now: number): resetAt is string {
  if (!resetAt) return false;
  const at = Date.parse(resetAt);
  return Number.isFinite(at) && at > now;
}

/** The budget is spent and the server told us when it comes back. */
export function isChatLocked(
  remaining: number | null,
  resetAt: string | null,
  now: number,
): boolean {
  return remaining === 0 && resetPending(resetAt, now);
}

export function formatResetTime(resetAt: string): string {
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(resetAt));
}

function questionsLeft(count: number): string {
  if (count === 0) return "No questions left";
  return `${count} ${count === 1 ? "question" : "questions"} left`;
}

/**
 * "1 question left · resets 3:42 PM" during a window, or "3 questions left
 * this hour" when none is open or the last one has reset. Null when the count
 * is unknown: a spent budget with no reset time, or no budget from the server.
 */
export function quotaLabel(
  remaining: number | null,
  resetAt: string | null,
  perHour: number | null,
  now: number,
): string | null {
  if (remaining !== null && resetPending(resetAt, now)) {
    return `${questionsLeft(remaining)} · resets ${formatResetTime(resetAt)}`;
  }
  if (remaining !== null && !resetAt) return null;
  return perHour ? `${questionsLeft(perHour)} this hour` : null;
}
