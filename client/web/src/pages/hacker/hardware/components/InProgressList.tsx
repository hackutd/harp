import { IconChevronRight, IconCpu, IconPrinter } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { Link } from "react-router";

import {
  formatClock,
  hardwareStage,
  hardwareStatusLine,
  lineQuantity,
} from "@/shared/lib/hardware";
import { type PrintJob, printStatusLine } from "@/shared/lib/prints";
import { cn } from "@/shared/lib/utils";

import { type DeskEntry, entryId } from "../utils";

/** The second line of a row: what it is, and where to go when it matters. */
function subline(entry: DeskEntry, now: number): string {
  if (entry.kind === "print") {
    const { job } = entry;
    const name =
      job.copies > 1 ? `${job.file_name} × ${job.copies}` : job.file_name;
    return job.status === "ready"
      ? `${name} · pick up at ECSW 1.160 - Workshop`
      : name;
  }
  const req = entry.request;
  const stage = hardwareStage(req, now);
  const units = req.lines.reduce((n, l) => n + lineQuantity(l, stage), 0);
  const items = `${units} ${units === 1 ? "item" : "items"}`;
  switch (stage) {
    case "held":
      return `${items} · by ${formatClock(req.pickup_by!)} at the hardware desk`;
    case "expired":
      return `${items} · ask at the hardware desk`;
    case "pending":
      return `${items} · requested ${formatClock(req.created_at)}`;
    default:
      return items;
  }
}

interface InProgressListProps {
  entries: DeskEntry[];
  /** Opens an entry's card on the page. */
  onOpen?: (entry: DeskEntry) => void;
  /** Where an entry links to, for lists off the page. */
  linkTo?: (entry: DeskEntry) => string;
  /** Opens the fix upload for a print the desk sent back. */
  onFix?: (job: PrintJob) => void;
  /** Plain rows on the surface behind, split only by hairlines. */
  flat?: boolean;
}

/** The team's hardware requests and prints still in motion, one row each. */
export function InProgressList({
  entries,
  onOpen,
  linkTo,
  onFix,
  flat = false,
}: InProgressListProps) {
  // Pickup countdowns follow the clock between refreshes.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  return (
    <ul
      className={cn(
        "divide-y divide-ink/10",
        !flat &&
          "overflow-hidden rounded-lg bg-surface theme-light:border theme-light:border-ink/10",
      )}
    >
      {entries.map((entry) => {
        const Icon = entry.kind === "hardware" ? IconCpu : IconPrinter;
        const fix =
          onFix &&
          entry.kind === "print" &&
          entry.job.status === "changes_requested"
            ? entry.job
            : null;
        const body = (
          <>
            <Icon
              className="size-5 shrink-0 text-ink/65"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-normal text-ink">
                {entry.kind === "hardware"
                  ? hardwareStatusLine(entry.request, now)
                  : printStatusLine(entry.job, now)}
              </span>
              <span className="mt-0.5 block truncate text-xs font-light text-ink/55">
                {subline(entry, now)}
              </span>
            </span>
            {!fix && (
              <IconChevronRight
                className="size-4 shrink-0 text-ink/40"
                strokeWidth={1.5}
                aria-hidden="true"
              />
            )}
          </>
        );
        const rowClass = cn(
          "flex min-w-0 flex-1 items-center gap-3 py-3 text-left transition-colors hover:bg-surface-2",
          flat ? "px-1" : "px-4",
        );
        return (
          <li key={entryId(entry)} className="flex items-center">
            {linkTo ? (
              <Link to={linkTo(entry)} className={rowClass}>
                {body}
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => onOpen?.(entry)}
                className={rowClass}
              >
                {body}
              </button>
            )}
            {fix && (
              <button
                type="button"
                onClick={() => onFix?.(fix)}
                className="mr-3 h-9 shrink-0 rounded-full bg-tide px-4 text-sm font-normal text-white transition-colors hover:bg-tide-hover active:scale-[0.98]"
              >
                Upload fixed file
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
