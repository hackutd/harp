import { MS_PER_DAY } from "./constants";

export const MINUTES_PER_DAY = 24 * 60;

export function getDateRange(start: Date, end: Date) {
  const days: Date[] = [];
  for (let current = start; current <= end; ) {
    days.push(current);
    current = new Date(current.getTime() + MS_PER_DAY);
  }
  return days;
}

export function formatDayHeader(date: Date) {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(date);
}

export function formatMinuteTime(minute: number) {
  // Overnight ends run past 1440, so wrap onto the next day's clock.
  const safeMinute =
    ((minute % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  const hour24 = Math.floor(safeMinute / 60);
  const suffix = hour24 >= 12 ? "PM" : "AM";
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour12}:${String(safeMinute % 60).padStart(2, "0")} ${suffix}`;
}

export function formatDuration(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!hours) return `${rest} min`;
  return rest ? `${hours} hr ${rest} min` : `${hours} hr`;
}

// Reads a typed clock time ("9", "930p", "9:30 pm", "21:15") as minutes past
// midnight. A bare 1-12 hour is ambiguous, so it yields both AM and PM.
export function parseTimeCandidates(text: string): number[] {
  const match = /^(\d{1,2})(?::?(\d{2}))?\s*(?:([ap])\.?m?\.?)?$/.exec(
    text.trim().toLowerCase(),
  );
  if (!match) return [];

  const hour = Number(match[1]);
  const minute = Number(match[2] ?? 0);
  const meridiem = match[3];
  if (minute > 59) return [];

  if (meridiem) {
    if (hour < 1 || hour > 12) return [];
    return [(hour % 12) * 60 + minute + (meridiem === "p" ? 720 : 0)];
  }
  if (hour > 23) return [];
  if (hour === 0 || hour > 12) return [hour * 60 + minute];
  const am = (hour % 12) * 60 + minute;
  return [am, am + 720];
}

// Builds the event instant from a day column + minute of day in the admin's
// LOCAL timezone (then serialized with toISOString for the API). This must stay
// local so it round-trips with getLocalParts() when the schedule is read back.
export function dateForMinute(day: Date, minute: number) {
  return new Date(
    day.getFullYear(),
    day.getMonth(),
    day.getDate(),
    0,
    minute,
    0,
    0,
  );
}
