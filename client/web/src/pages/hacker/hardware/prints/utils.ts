import { isActivePrint } from "@/shared/lib/prints";

import type { PrinterState, PrintsPageData } from "./types";

/** "3 printing · 2 free · 1 offline", leaving out the states nobody's in. */
export function printerSummary(printers: PrinterState[]): string {
  const count = (status: PrinterState["status"]) =>
    printers.filter((p) => p.status === status).length;
  return [
    [count("printing"), "printing"],
    [count("idle"), "free"],
    [count("offline"), "offline"],
  ]
    .filter(([n]) => n)
    .map(([n, label]) => `${n} ${label}`)
    .join(" · ");
}

/** Why the team can't send a new print right now, or null when they can. */
export function printBlockedReason(page: PrintsPageData): string | null {
  if (!page.requests_open) return "3D prints open during hacking.";
  if (!page.checked_in) return "Check in at the event to send a print.";
  if (page.jobs.filter(isActivePrint).length >= page.max_active_jobs) {
    return `Your team can have ${page.max_active_jobs} prints going at once. Send another after one is picked up.`;
  }
  return null;
}
