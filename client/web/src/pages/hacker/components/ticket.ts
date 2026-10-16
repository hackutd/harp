import { useEffect } from "react";

import { parseDateOnly } from "@/shared/lib/datetime";
import {
  type AcceptanceTicket,
  useAcceptanceTicketStore,
} from "@/shared/stores";
import type { Application } from "@/types";

const SEEN_PREFIX = "harp-ticket:";

// shortcut: hardcoded venue, move to the hackathon config once it has one.
export const DESTINATION =
  "UTD - Engineering and Computer Science West Building";

export function ticketFor(application: Application): AcceptanceTicket {
  const name = [
    application.responses.first_name,
    application.responses.last_name,
  ]
    .filter((v): v is string => typeof v === "string" && v.trim() !== "")
    .map((v) => v.trim())
    .join(" ");
  return {
    name: name || "Hacker",
    code: ticketCode(application.id),
    walkIn: application.promoted_walk_in === true,
  };
}

/** The ticket number: the application ID's first six hex digits. */
export function ticketCode(applicationID: string): string {
  return applicationID.replace(/-/g, "").slice(0, 6).toUpperCase();
}

/** "November 7-8" from the date-only hackathon start and end settings. */
export function ticketDate(
  start: string | null,
  end: string | null,
): string | null {
  const s = parseDateOnly(start);
  if (!s) return null;
  const e = parseDateOnly(end);
  const month = (d: Date) => d.toLocaleString("en-US", { month: "long" });
  if (!e || e.getTime() <= s.getTime()) return `${month(s)} ${s.getDate()}`;
  if (e.getMonth() === s.getMonth()) {
    return `${month(s)} ${s.getDate()}-${e.getDate()}`;
  }
  return `${month(s)} ${s.getDate()} - ${month(e)} ${e.getDate()}`;
}

/** Plays the ticket the first time this browser sees the acceptance. */
export function useAcceptanceTicketOnce(application: Application) {
  const play = useAcceptanceTicketStore((s) => s.play);
  useEffect(() => {
    if (application.status !== "accepted") return;
    const key = SEEN_PREFIX + application.id;
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, "1");
    } catch {
      // No storage means no memory of it; better never than on every visit.
      return;
    }
    play(ticketFor(application));
  }, [application, play]);
}
