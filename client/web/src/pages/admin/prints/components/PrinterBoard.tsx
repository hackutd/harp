import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { formatClock, memberName } from "@/shared/lib/hardware";
import { finishAt, type Printer, type PrintJob } from "@/shared/lib/prints";
import { cn } from "@/shared/lib/utils";

import type { PrintAction } from "../types";
import { isRunningOver, printProgress } from "../utils";

interface PrinterBoardProps {
  printers: Printer[];
  printing: PrintJob[];
  selectedId: string | null;
  onSelect: (job: PrintJob) => void;
  onAction: (job: PrintJob, action: PrintAction) => void;
}

/** One card per printer: idle, offline, or what it's running and how far. */
export function PrinterBoard({
  printers,
  printing,
  selectedId,
  onSelect,
  onAction,
}: PrinterBoardProps) {
  // Progress bars and "running over" follow the clock between polls.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const byPrinter = new Map(printing.map((j) => [j.printer_id, j]));

  return (
    <div className="grid shrink-0 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
      {printers.map((printer) => {
        const job = byPrinter.get(printer.id);
        const done = job ? finishAt(job) : null;
        const over = job ? isRunningOver(job, now) : false;
        return (
          <Card
            key={printer.id}
            className={cn(
              "gap-2 p-4",
              job?.id === selectedId && "ring-2 ring-ring",
              printer.offline && !job && "opacity-60",
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-sm font-medium">
                {printer.name}
              </span>
              <span
                className={cn(
                  "text-xs",
                  job ? "text-foreground" : "text-muted-foreground",
                )}
              >
                {job ? "Printing" : printer.offline ? "Offline" : "Idle"}
              </span>
            </div>
            {job ? (
              <>
                <button
                  type="button"
                  onClick={() => onSelect(job)}
                  className="min-w-0 text-left"
                >
                  <p className="truncate text-sm hover:underline">
                    {job.file_name}
                    {job.copies > 1 && (
                      <span className="text-muted-foreground">
                        {" "}
                        × {job.copies}
                      </span>
                    )}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {job.members[0] ? memberName(job.members[0]) : "Team"}
                  </p>
                </button>
                <Progress value={printProgress(job, now)} className="h-1.5" />
                <p
                  className={cn(
                    "text-xs",
                    over ? "text-destructive" : "text-muted-foreground",
                  )}
                >
                  {over
                    ? `Running over (due ${formatClock(done!.toISOString())})`
                    : done
                      ? `Done around ${formatClock(done.toISOString())}`
                      : "No estimate"}
                </p>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    className="flex-1"
                    onClick={() => onAction(job, "done")}
                  >
                    Done
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="flex-1"
                    onClick={() => onAction(job, "retry")}
                  >
                    Failed
                  </Button>
                </div>
              </>
            ) : (
              <p className="text-xs text-muted-foreground">
                {printer.offline
                  ? "Back online from the Printers tab."
                  : "Start a queued print on it."}
              </p>
            )}
          </Card>
        );
      })}
    </div>
  );
}
