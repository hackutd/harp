import { IconDownload } from "@tabler/icons-react";

import { StlViewer } from "@/components/StlViewer";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatAnswer } from "@/pages/admin/_shared";
import { useFileBytes } from "@/shared/hooks";
import { buildUrl } from "@/shared/lib/api";
import { formatClock, formatWhen, memberName } from "@/shared/lib/hardware";
import {
  bedFit,
  finishAt,
  formatDuration,
  formatSize,
  messageThread,
  PRINT_STATUS_LABELS,
  type PrintBed,
  type PrintJob,
  queueText,
} from "@/shared/lib/prints";
import { cn } from "@/shared/lib/utils";
import type { ApplicationSchemaField } from "@/types";

import { printFilePath } from "../api";
import type { PrintAction } from "../types";
import { actionsFor, STATUS_BADGES } from "../utils";

const ACTION_LABELS: Record<PrintAction, string> = {
  approve: "Approve",
  changes: "Ask for changes",
  reject: "Turn down",
  start: "Start printing",
  retry: "Print failed, retry",
  done: "Mark done",
  pickup: "Picked up",
};

const FIT_LABELS = {
  fits: "Fits the bed",
  too_big: "Bigger than the bed",
  tiny: "Tiny: inches?",
};

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-medium text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

interface PrintDetailProps {
  job: PrintJob;
  bed: PrintBed;
  schema: ApplicationSchemaField[];
  saving: boolean;
  onAction: (action: PrintAction) => void;
}

export function PrintDetail({
  job,
  bed,
  schema,
  saving,
  onAction,
}: PrintDetailProps) {
  const file = useFileBytes(printFilePath(job));
  const fit = bedFit(job.size_mm, bed);
  const done = finishAt(job);
  const thread = messageThread(job);
  const answered = schema.filter((f) => f.id in job.responses);

  const timeline: [string, string | null | undefined, string?][] = [
    ["Sent", job.created_at],
    [
      job.status === "rejected"
        ? "Turned down"
        : job.status === "changes_requested"
          ? "Sent back"
          : "Approved",
      job.status === "cancelled" ? null : job.decided_at,
      job.decided_by_email ?? undefined,
    ],
    ["Started", job.started_at],
    ["Finished", job.finished_at],
    ["Picked up", job.picked_up_at],
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-lg font-medium">{job.file_name}</h2>
          <p className="text-sm text-muted-foreground">
            {job.copies} {job.copies === 1 ? "copy" : "copies"} · sent{" "}
            {formatWhen(job.created_at)}
          </p>
        </div>
        <Badge className={STATUS_BADGES[job.status]}>
          {PRINT_STATUS_LABELS[job.status]}
        </Badge>
      </div>

      {actionsFor(job.status).length > 0 && (
        <div className="flex flex-wrap gap-2">
          {actionsFor(job.status).map((action, i) => (
            <Button
              key={action}
              size="sm"
              disabled={saving}
              variant={
                action === "reject"
                  ? "outline"
                  : i === 0
                    ? "default"
                    : "outline"
              }
              className={action === "reject" ? "text-destructive" : undefined}
              onClick={() => onAction(action)}
            >
              {ACTION_LABELS[action]}
            </Button>
          ))}
        </div>
      )}

      <Section title="Model">
        {file?.data ? (
          <StlViewer data={file.data} label={job.file_name} className="h-72" />
        ) : file?.error ? (
          <p className="text-sm text-muted-foreground">{file.error}</p>
        ) : (
          // A big model takes a few seconds to arrive; say so, so it doesn't
          // read as broken.
          <Skeleton className="flex h-72 w-full items-center justify-center rounded-xl text-sm text-muted-foreground">
            Loading the model…
          </Skeleton>
        )}
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="tabular-nums">{formatSize(job.size_mm)}</span>
          <Badge variant={fit === "fits" ? "secondary" : "destructive"}>
            {FIT_LABELS[fit]}
          </Badge>
          <span className="text-muted-foreground tabular-nums">
            {job.triangles.toLocaleString()} triangles
          </span>
          <Button asChild size="sm" variant="outline" className="ml-auto">
            <a href={buildUrl(printFilePath(job))} download={job.file_name}>
              <IconDownload className="size-4" />
              Download STL
            </a>
          </Button>
        </div>
      </Section>

      {(job.status === "queued" || job.status === "printing") && (
        <Section title="Queue">
          <p className="text-sm">
            {job.status === "queued"
              ? queueText(job.queue_position).replace("yours", "this one")
              : `On ${job.printer_name ?? "a printer"}${
                  job.est_minutes
                    ? `, ${formatDuration(job.est_minutes)} estimate`
                    : ""
                }${done ? `, done around ${formatClock(done.toISOString())}` : ""}`}
          </p>
        </Section>
      )}

      {thread.length > 0 && (
        <Section title="Messages">
          <ul className="space-y-3 rounded-lg border p-3">
            {thread.map((m) => (
              <li
                key={m.from}
                className={cn(
                  "flex flex-col gap-1",
                  m.from === "desk" ? "items-end" : "items-start",
                )}
              >
                <span className="px-1 text-xs text-muted-foreground">
                  {m.from === "desk" ? "Print desk" : "Team"}
                </span>
                <p
                  className={cn(
                    "max-w-[85%] rounded-2xl px-3 py-2 text-sm break-words whitespace-pre-line",
                    m.from === "desk"
                      ? "rounded-br-sm bg-tide text-white"
                      : "rounded-bl-sm bg-muted",
                  )}
                >
                  {m.text}
                </p>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title={job.team_name ? `Team · ${job.team_name}` : "Team"}>
        <ul className="space-y-2">
          {job.members.map((m) => (
            <li key={m.user_id} className="flex items-center gap-3">
              <Avatar className="size-10">
                {m.photo_url && <AvatarImage src={m.photo_url} alt="" />}
                <AvatarFallback>
                  {memberName(m).slice(0, 1).toUpperCase()}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{memberName(m)}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {m.email}
                </p>
              </div>
              <Badge variant={m.checked_in ? "secondary" : "outline"}>
                {m.checked_in ? "Checked in" : "Not checked in"}
              </Badge>
            </li>
          ))}
        </ul>
      </Section>

      {answered.length > 0 && (
        <Section title="Answers">
          <dl className="space-y-3">
            {answered.map((field) => (
              <div key={field.id}>
                <dt className="text-xs text-muted-foreground">{field.label}</dt>
                <dd className="text-sm whitespace-pre-line">
                  {formatAnswer(job.responses[field.id])}
                </dd>
              </div>
            ))}
          </dl>
        </Section>
      )}

      <Section title="Timeline">
        <ol className="space-y-1.5 text-sm">
          {timeline
            .filter(([, at]) => at)
            .map(([label, at, by]) => (
              <li key={label} className="flex justify-between gap-4">
                <span>
                  {label}
                  {by && (
                    <span className="text-muted-foreground"> by {by}</span>
                  )}
                </span>
                <span className="text-muted-foreground tabular-nums">
                  {formatWhen(at!)}
                </span>
              </li>
            ))}
        </ol>
      </Section>
    </div>
  );
}
