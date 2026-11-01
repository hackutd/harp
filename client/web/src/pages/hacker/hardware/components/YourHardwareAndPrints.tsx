import { useEffect, useState } from "react";

import type { HardwareRequest } from "@/shared/lib/hardware";
import type { PrintJob } from "@/shared/lib/prints";

import { fetchHardwarePage } from "../api";
import { fetchPrintsPage } from "../prints/api";
import { activeEntries, type DeskEntry } from "../utils";
import { InProgressList } from "./InProgressList";

/** Opens the requests page on an entry's card. */
function entryPath(entry: DeskEntry): string {
  return entry.kind === "hardware"
    ? `/app/hardware/requests?request=${entry.request.id}`
    : `/app/hardware/requests?print=${entry.job.id}`;
}

/**
 * The team's hardware requests and prints in motion, for the dashboard: on a
 * phone, where Hardware isn't in the tab bar, this is the way back to them.
 * Render it only for hackers who can open the hardware page. Shows nothing
 * until something is in motion.
 */
export function YourHardwareAndPrints() {
  const [requests, setRequests] = useState<HardwareRequest[]>([]);
  const [jobs, setJobs] = useState<PrintJob[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    void fetchHardwarePage(controller.signal).then((res) => {
      if (!controller.signal.aborted && res.status === 200 && res.data) {
        setRequests(res.data.requests);
      }
    });
    void fetchPrintsPage(controller.signal).then((res) => {
      if (!controller.signal.aborted && res.status === 200 && res.data) {
        setJobs(res.data.jobs);
      }
    });
    return () => controller.abort();
  }, []);

  const entries = activeEntries(requests, jobs);
  if (entries.length === 0) return null;
  return (
    <section className="mt-5">
      <h2 className="mb-2.5 text-base font-normal text-ink">
        Your hardware &amp; prints
      </h2>
      <InProgressList entries={entries} linkTo={entryPath} />
    </section>
  );
}
