import { useEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { FilterTabs, SearchBar } from "@/pages/admin/_shared";
import { formatClock, memberName } from "@/shared/lib/hardware";
import { PRINT_STATUS_LABELS, type PrintJob } from "@/shared/lib/prints";
import { cn } from "@/shared/lib/utils";

import { usePrintsStore } from "../store";
import type { PrintAction, PrintFilter } from "../types";
import { STATUS_BADGES } from "../utils";
import { type DialogAction, PrintActionDialog } from "./PrintActionDialog";
import { PrintDetail } from "./PrintDetail";
import { PrinterBoard } from "./PrinterBoard";

/** How often the desk refreshes while it has the queue open. */
const POLL_MS = 15_000;

const DIALOG_ACTIONS: PrintAction[] = ["changes", "reject", "retry", "start"];

function rowTime(job: PrintJob): string {
  switch (job.status) {
    case "queued":
      return `#${(job.queue_position ?? 0) + 1} in line`;
    case "printing":
      return job.printer_name ?? "Printing";
    case "ready":
      return job.finished_at ? `Done ${formatClock(job.finished_at)}` : "Ready";
    default:
      return `Sent ${formatClock(job.created_at)}`;
  }
}

export function QueueTab() {
  const jobs = usePrintsStore((s) => s.jobs);
  const counts = usePrintsStore((s) => s.counts);
  const printing = usePrintsStore((s) => s.printing);
  const printers = usePrintsStore((s) => s.printers);
  const schema = usePrintsStore((s) => s.schema);
  const bed = usePrintsStore((s) => s.bed);
  const loading = usePrintsStore((s) => s.loading);
  const saving = usePrintsStore((s) => s.saving);
  const filter = usePrintsStore((s) => s.filter);
  const query = usePrintsStore((s) => s.query);
  const selectedId = usePrintsStore((s) => s.selectedId);
  const { fetchJobs, setFilter, setQuery, select, act } =
    usePrintsStore.getState();

  const [search, setSearch] = useState(query);
  // The dialog keeps the job it was opened on, so a poll can't swap another
  // team in underneath it; if that job moved on, the server refuses.
  const [active, setActive] = useState<{
    action: DialogAction;
    job: PrintJob;
  } | null>(null);
  // A job on the board can be selected from any tab.
  const selected =
    jobs.find((j) => j.id === selectedId) ??
    printing.find((j) => j.id === selectedId) ??
    null;

  useEffect(() => {
    const controller = new AbortController();
    void fetchJobs(controller.signal);
    // The desk laptop stays on this page: new prints show up on their own.
    const timer = setInterval(() => {
      if (document.visibilityState === "visible")
        void fetchJobs(undefined, true);
    }, POLL_MS);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [fetchJobs]);

  useEffect(() => {
    if (search === query) return;
    const timer = setTimeout(() => setQuery(search), 300);
    return () => clearTimeout(timer);
  }, [search, query, setQuery]);

  const handleAction = (job: PrintJob, action: PrintAction) => {
    if (DIALOG_ACTIONS.includes(action)) {
      setActive({ action: action as DialogAction, job });
    } else {
      void act(job.id, action);
    }
  };

  const options: { value: PrintFilter; label: string; count?: number }[] = [
    { value: "review", label: "Review", count: counts.review },
    { value: "changes", label: "Needs changes", count: counts.changes },
    { value: "queue", label: "Queue", count: counts.queue },
    { value: "printing", label: "Printing", count: counts.printing },
    { value: "ready", label: "Ready", count: counts.ready },
    { value: "done", label: "Done", count: counts.done },
    { value: "all", label: "All" },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {printers.length > 0 ? (
        <PrinterBoard
          printers={printers}
          printing={printing}
          selectedId={selectedId}
          onSelect={(job) => select(job.id)}
          onAction={handleAction}
        />
      ) : (
        !loading && (
          <Card className="shrink-0 p-4 text-sm text-muted-foreground">
            Add the desk&apos;s printers on the Printers tab to start prints.
          </Card>
        )
      )}

      <div className="@container flex shrink-0 items-center justify-between gap-3">
        <FilterTabs
          options={options}
          value={filter}
          onValueChange={(v) => setFilter(v as PrintFilter)}
          aria-label="Print status"
        />
        <SearchBar
          value={search}
          onChange={setSearch}
          placeholder="Search by file, name or email"
        />
      </div>

      <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-[minmax(260px,340px)_1fr]">
        <Card className="min-h-0 overflow-y-auto py-0">
          {loading && jobs.length === 0 ? (
            <div className="space-y-2 p-3">
              {[...Array(5)].map((_, i) => (
                <Skeleton key={i} className="h-16 w-full" />
              ))}
            </div>
          ) : jobs.length === 0 ? (
            <p className="p-8 text-center text-sm text-muted-foreground">
              {query ? "No prints match that search." : "Nothing here."}
            </p>
          ) : (
            <ul className="divide-y">
              {jobs.map((job) => (
                <li key={job.id}>
                  <button
                    type="button"
                    onClick={() => select(job.id)}
                    className={cn(
                      "w-full px-4 py-3 text-left transition-colors hover:bg-muted/50",
                      job.id === selectedId && "bg-muted",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium">
                        {job.file_name}
                      </span>
                      {filter === "all" || filter === "done" ? (
                        <Badge className={STATUS_BADGES[job.status]}>
                          {PRINT_STATUS_LABELS[job.status]}
                        </Badge>
                      ) : (
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {rowTime(job)}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      {job.members[0] ? memberName(job.members[0]) : "Team"}
                      {job.members.length > 1 && ` +${job.members.length - 1}`}
                      {job.copies > 1 && ` · ${job.copies} copies`}
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="min-h-0 overflow-y-auto p-6">
          {selected ? (
            <PrintDetail
              job={selected}
              bed={bed}
              schema={schema}
              saving={saving}
              onAction={(action) => handleAction(selected, action)}
            />
          ) : (
            <p className="py-16 text-center text-sm text-muted-foreground">
              Pick a print to see the model, the team and what to do next.
            </p>
          )}
        </Card>
      </div>

      <PrintActionDialog
        key={active ? `${active.action}:${active.job.id}` : "closed"}
        action={active?.action ?? null}
        job={active?.job ?? null}
        onClose={() => setActive(null)}
      />
    </div>
  );
}
