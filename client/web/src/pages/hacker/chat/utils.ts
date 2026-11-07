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

/**
 * "1 question left · resets 3:42 PM". Null when the count is unknown or the
 * window it describes has already reset, since it would no longer be true.
 */
export function quotaLabel(
  remaining: number | null,
  resetAt: string | null,
  now: number,
): string | null {
  if (remaining === null || !resetPending(resetAt, now)) return null;
  const count =
    remaining === 0
      ? "No questions left"
      : `${remaining} ${remaining === 1 ? "question" : "questions"} left`;
  return `${count} · resets ${formatResetTime(resetAt)}`;
}
