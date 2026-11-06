import type { ScheduleItem } from "@/types";

/** The built-in starter, answered from the schedule without the model. */
export const SCHEDULE_QUESTION = "What's happening now, and what's next?";

export const SCHEDULE_UNAVAILABLE =
  "I couldn't load the schedule just now. The Schedule page has every event.";

interface Timed {
  item: ScheduleItem;
  start: number;
  end: number;
}

function sameLocalDay(a: number, b: number): boolean {
  return new Date(a).toDateString() === new Date(b).toDateString();
}

/** "3:30 PM" today, "Sat 9:00 AM" any other day, in the viewer's zone. */
function formatWhen(at: number, now: number): string {
  return new Intl.DateTimeFormat("en-US", {
    ...(sameLocalDay(at, now) ? {} : { weekday: "short" }),
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(at));
}

function at(item: ScheduleItem): string {
  const location = item.location.trim();
  return location ? ` (${location})` : "";
}

function list(lines: string[]): string {
  return lines.map((line) => `• ${line}`).join("\n");
}

/**
 * Answers SCHEDULE_QUESTION from the schedule as of `now`: what is running
 * and until when, then whatever starts next (every event sharing that start
 * time). Times are the viewer's local time, like the Schedule page.
 */
export function scheduleAnswer(items: ScheduleItem[], now: number): string {
  const events: Timed[] = items
    .map((item) => ({
      item,
      start: Date.parse(item.start_time),
      end: Date.parse(item.end_time),
    }))
    .filter((e) => Number.isFinite(e.start) && Number.isFinite(e.end))
    .sort((a, b) => a.start - b.start || a.end - b.end);

  if (events.length === 0) {
    return "The schedule hasn't been posted yet. Check back closer to the event.";
  }

  const current = events.filter((e) => e.start <= now && now < e.end);
  const upcoming = events.filter((e) => e.start > now);
  const nextStart = upcoming[0]?.start;
  const next = upcoming.filter((e) => e.start === nextStart);

  const parts: string[] = [];

  if (current.length === 1) {
    const [e] = current;
    parts.push(
      `Right now: ${e.item.event_name}${at(e.item)}, until ${formatWhen(e.end, now)}.`,
    );
  } else if (current.length > 1) {
    parts.push(
      `Happening now:\n${list(
        current.map(
          (e) =>
            `${e.item.event_name}${at(e.item)}, until ${formatWhen(e.end, now)}`,
        ),
      )}`,
    );
  } else if (next.length > 0) {
    parts.push("Nothing is on right now.");
  }

  if (nextStart !== undefined) {
    const minutes = Math.max(1, Math.round((nextStart - now) / 60_000));
    const when =
      minutes < 60
        ? `in ${minutes} ${minutes === 1 ? "minute" : "minutes"} (${formatWhen(nextStart, now)})`
        : `at ${formatWhen(nextStart, now)}`;
    if (next.length === 1) {
      parts.push(
        `Up next ${when}: ${next[0].item.event_name}${at(next[0].item)}.`,
      );
    } else {
      parts.push(
        `Up next ${when}:\n${list(next.map((e) => `${e.item.event_name}${at(e.item)}`))}`,
      );
    }
  } else if (current.length > 0) {
    parts.push("That's the last thing on the schedule.");
  } else {
    parts.push("Everything on the schedule has wrapped up. Thanks for coming!");
  }

  return parts.join("\n\n");
}
