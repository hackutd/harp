import { IconChevronRight, IconPrinter } from "@tabler/icons-react";
import { memo, useState } from "react";

import { Button } from "@/components/ui/button";
import { buildUrl } from "@/shared/lib/api";
import { formatClock, memberName } from "@/shared/lib/hardware";
import {
  finishAt,
  formatSize,
  PRINT_STATUS_LABELS,
  type PrintJob,
  type PrintJobStatus,
  printStatusLine,
  queueText,
  startEstimate,
} from "@/shared/lib/prints";
import { cn } from "@/shared/lib/utils";

import { ConfirmDialog } from "../../components/ConfirmDialog";
import { StepProgress, type StepTone } from "../../components/StepProgress";
import { printTitle } from "../../utils";
import { printPreviewPath } from "../api";

const STEPS = ["Sent", "Queued", "Printing", "Ready", "Picked up"];

/** Which step a print is on, and how its bar reads. */
function progress(job: PrintJob): [number, StepTone] {
  switch (job.status) {
    case "pending":
      return [0, "progress"];
    case "changes_requested":
      return [0, "warning"];
    case "rejected":
      return [1, "danger"];
    case "cancelled":
      return [job.decided_at ? 1 : 0, "muted"];
    case "queued":
      return [1, "progress"];
    case "printing":
      return [2, "progress"];
    case "ready":
      return [3, "progress"];
    case "picked_up":
      return [4, "done"];
  }
}

const FINISHED: PrintJobStatus[] = ["picked_up", "rejected", "cancelled"];

const CANCELLABLE: PrintJobStatus[] = [
  "pending",
  "changes_requested",
  "queued",
];

function StatusMessage({ job }: { job: PrintJob }) {
  switch (job.status) {
    case "pending":
      return (
        <p className="text-sm font-light text-ink/65">
          The print desk is checking your file. Your team hears as soon as
          it&apos;s in the queue.
        </p>
      );
    case "changes_requested":
      return (
        <p className="text-sm font-light text-ink/65">
          Upload a fixed file and it goes back for review, keeping its place in
          line.
        </p>
      );
    case "queued":
      return (
        <div>
          <h3 className="text-xl font-light tracking-tight text-ink">
            {queueText(job.queue_position)}
          </h3>
          <p className="mt-1 text-sm font-light text-ink/65">
            {startEstimate(job) ?? ""} We&apos;ll let you know when it starts
            printing.
          </p>
        </div>
      );
    case "printing": {
      const done = finishAt(job);
      return (
        <div>
          <h3 className="text-xl font-light tracking-tight text-ink">
            {done
              ? `Done around ${formatClock(done.toISOString())}`
              : "Printing now"}
          </h3>
          <p className="mt-1 text-sm font-light text-ink/65">
            On {job.printer_name ?? "one of our printers"}. Prints can run long;
            we&apos;ll tell you the moment it&apos;s ready.
          </p>
        </div>
      );
    }
    case "ready":
      return (
        <div>
          <h3 className="text-xl font-light tracking-tight text-ink">
            Pick it up at ECSW 1.160 - Workshop
          </h3>
          <p className="mt-1 text-sm font-light text-ink/65">
            Anyone on your team can collect it.
          </p>
        </div>
      );
    case "picked_up":
      return (
        <p className="text-sm font-light text-ink/65">
          Picked up
          {job.picked_up_at ? ` at ${formatClock(job.picked_up_at)}` : ""}. Good
          luck with the build.
        </p>
      );
    case "rejected":
      return (
        <p className="text-sm font-light text-ink/65">
          We can&apos;t print this one. Come talk to us at ECSW 1.160 - Workshop
          if you have questions.
        </p>
      );
    default:
      return null;
  }
}

/**
 * The picture of the model the sender's browser drew, kept for every print,
 * picked up ones included. A print without one (no WebGL when it was sent)
 * leaves it out; the card works without it.
 */
function PrintPicture({ job }: { job: PrintJob }) {
  const [missing, setMissing] = useState(false);
  const faded = FINISHED.includes(job.status);
  return (
    <span className="polaroid-photo polaroid-photo-short relative block w-full overflow-hidden">
      {missing ? (
        <span
          aria-hidden
          className={cn(
            "flex size-full items-center justify-center",
            faded ? "opacity-25" : "opacity-60",
          )}
        >
          <IconPrinter className="size-12" strokeWidth={1.25} />
        </span>
      ) : (
        <img
          src={buildUrl(printPreviewPath(job))}
          alt={`Preview of ${job.file_name}`}
          loading="lazy"
          onError={() => setMissing(true)}
          className={cn(
            "size-full object-contain p-2",
            faded && "opacity-50 grayscale",
          )}
        />
      )}
    </span>
  );
}

/** The one line a card has room for: what's next, or how it ended. */
function nextStep(job: PrintJob): string {
  switch (job.status) {
    case "pending":
      return "The desk is checking your file";
    case "changes_requested":
      return job.staff_message || "The desk asked for changes";
    case "queued":
      return printStatusLine(job);
    case "printing": {
      const done = finishAt(job);
      return done
        ? `Done around ${formatClock(done.toISOString())}`
        : "Printing now";
    }
    case "ready":
      return "Pick up at ECSW 1.160 - Workshop";
    case "picked_up":
      return job.picked_up_at
        ? `Picked up ${formatClock(job.picked_up_at)}`
        : "Picked up";
    case "rejected":
      return "Ask at ECSW 1.160 - Workshop";
    case "cancelled":
      return "You cancelled this print";
  }
}

interface PrintJobCardProps {
  job: PrintJob;
  /** Opens the print's details. */
  onOpen: (job: PrintJob) => void;
  onFix: (job: PrintJob) => void;
}

/**
 * One print as a polaroid: the model, its file, a step bar and the next
 * thing to do. The rest opens from it; a fix upload stays on the card.
 */
export const PrintJobCard = memo(function PrintJobCard({
  job,
  onOpen,
  onFix,
}: PrintJobCardProps) {
  const [step, tone] = progress(job);
  return (
    // Square corners and a bottom margin like the sides: .polaroid's own
    // radius and padding sit outside Tailwind's layers, hence the !s.
    <article className="polaroid flex h-full min-w-0 flex-col rounded-none! pb-3!">
      <button
        type="button"
        onClick={() => onOpen(job)}
        className="flex flex-1 flex-col text-left outline-none focus-visible:ring-2 focus-visible:ring-ink/40"
      >
        {/* Keyed by version: a fixed file brings a new picture. */}
        <PrintPicture key={job.file_version} job={job} />
        <span className="mt-2.5 flex w-full items-center gap-1.5 px-0.5">
          <IconPrinter
            className="size-4 shrink-0 opacity-60"
            strokeWidth={1.5}
            aria-hidden="true"
          />
          <span className="min-w-0 flex-1 truncate text-sm font-medium">
            {printTitle(job)}
          </span>
          <span className="shrink-0 text-xs font-light opacity-60">
            {formatClock(job.created_at)}
          </span>
        </span>
        <span className="mt-2.5 block w-full px-0.5">
          <StepProgress
            steps={STEPS}
            current={step}
            label={PRINT_STATUS_LABELS[job.status]}
            tone={tone}
            names={false}
          />
        </span>
        {/* Pinned to the bottom, so stretched cards line up. */}
        <span className="mt-auto flex w-full items-center gap-1 px-0.5 pt-2.5 text-xs font-light text-ink/65">
          <span className="min-w-0 flex-1 truncate">{nextStep(job)}</span>
          <IconChevronRight
            className="size-4 shrink-0 opacity-60"
            strokeWidth={1.5}
            aria-hidden="true"
          />
        </span>
      </button>
      {job.status === "changes_requested" && (
        <Button
          type="button"
          onClick={() => onFix(job)}
          className="mx-0.5 mt-2.5 h-auto min-h-10 rounded-full bg-tide py-2 text-sm leading-tight font-normal whitespace-normal text-white hover:bg-tide-hover"
        >
          Upload a fixed file
        </Button>
      )}
    </article>
  );
});

interface PrintDetailsProps {
  job: PrintJob;
  cancelling: boolean;
  onCancel: (id: string) => void;
  onFix: (job: PrintJob) => void;
}

/** Everything about a print, for its details sheet. */
export function PrintDetails({
  job,
  cancelling,
  onCancel,
  onFix,
}: PrintDetailsProps) {
  const [step, tone] = progress(job);
  return (
    <div className="flex flex-col">
      <PrintPicture key={job.file_version} job={job} />

      <div className="mt-4">
        <StepProgress
          steps={STEPS}
          current={step}
          label={PRINT_STATUS_LABELS[job.status]}
          tone={tone}
        />
      </div>

      <div className="mt-5">
        <StatusMessage job={job} />
      </div>

      {job.staff_message && (
        <div className="mt-4 border border-ink/10 p-3">
          <p className="text-xs font-medium text-ink/55">From the desk</p>
          <p className="mt-1 text-sm font-light whitespace-pre-line text-ink/85">
            {job.staff_message}
          </p>
        </div>
      )}

      <div className="mt-5 flex items-center justify-between gap-3 border-y border-ink/10 py-2.5 text-sm font-light">
        <span className="min-w-0 truncate text-ink">{job.file_name}</span>
        <span className="shrink-0 tabular-nums text-ink/65">
          × {job.copies}
        </span>
      </div>

      <dl className="mt-4 space-y-1 text-xs font-light text-ink/55">
        <div className="flex gap-1">
          <dt>Size:</dt>
          <dd className="tabular-nums">{formatSize(job.size_mm)}</dd>
        </div>
        <div className="flex gap-1">
          <dt>Team:</dt>
          <dd>{job.members.map(memberName).join(", ")}</dd>
        </div>
        <div className="flex gap-1">
          <dt>Sent:</dt>
          <dd>{formatClock(job.created_at)}</dd>
        </div>
      </dl>

      {job.status === "changes_requested" && (
        <Button
          type="button"
          onClick={() => onFix(job)}
          className="mt-5 h-11 rounded-full bg-tide text-sm font-normal text-white hover:bg-tide-hover"
        >
          Upload a fixed file
        </Button>
      )}

      {CANCELLABLE.includes(job.status) && (
        <ConfirmDialog
          trigger={
            <Button
              type="button"
              variant="ghost"
              loading={cancelling}
              className="mt-3 h-11 self-start rounded-full px-0 text-sm font-light text-destructive hover:bg-transparent hover:text-destructive/80"
            >
              Cancel print
            </Button>
          }
          title="Cancel this print?"
          description="It leaves the queue for good. You can send it again later."
          cancelLabel="Keep it"
          confirmLabel="Cancel print"
          onConfirm={() => onCancel(job.id)}
        />
      )}
    </div>
  );
}
