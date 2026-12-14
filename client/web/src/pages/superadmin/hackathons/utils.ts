import { parseDateOnly } from "@/shared/lib/datetime";

const DATE_FORMAT = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
});

/** "Nov 14, 2026 – Nov 16, 2026", one side alone, or a note that none is set. */
export function formatHackathonDates(
  start: string | null,
  end: string | null,
): string {
  const dates = [parseDateOnly(start), parseDateOnly(end)].filter(
    (d): d is Date => d !== null,
  );
  if (dates.length === 0) return "Dates not set";
  return dates.map((d) => DATE_FORMAT.format(d)).join(" – ");
}
