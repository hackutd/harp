import { IconChevronRight, IconCpu, IconId } from "@tabler/icons-react";
import { createElement, memo, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  categoryIcon,
  formatClock,
  type HardwareItem,
  type HardwareRequest,
  type HardwareStage,
  hardwareStage,
  lineQuantity,
  memberName,
  minutesUntil,
  STAGE_LABELS,
} from "@/shared/lib/hardware";
import { cn } from "@/shared/lib/utils";

import { requestTitle } from "../utils";
import { ConfirmDialog } from "./ConfirmDialog";
import { StepProgress, type StepTone } from "./StepProgress";

const STEPS = ["Requested", "Approved", "Picked up", "Returned"];

/** Which step a request is on, and how its bar reads. */
function progress(
  req: HardwareRequest,
  stage: HardwareStage,
): [number, StepTone] {
  switch (stage) {
    case "pending":
      return [0, "progress"];
    case "held":
      return [1, "progress"];
    case "expired":
      return [1, "warning"];
    case "out":
      return [2, "progress"];
    case "returned":
      return [3, "done"];
    case "rejected":
      return [1, "danger"];
    case "cancelled":
      return [req.decided_at ? 1 : 0, "muted"];
  }
}

const FINISHED: HardwareStage[] = ["returned", "rejected", "cancelled"];

/** The first item's photo, or its category's icon. */
function RequestPhoto({
  lines,
  items,
  faded,
}: {
  lines: HardwareRequest["lines"];
  items: HardwareItem[];
  faded: boolean;
}) {
  const byId = new Map(items.map((i) => [i.id, i]));
  const withPhoto = lines.find((l) => byId.get(l.item_id)?.photo_url);
  const cover = byId.get((withPhoto ?? lines[0])?.item_id ?? "");
  return (
    <span className="polaroid-photo polaroid-photo-short relative block w-full overflow-hidden">
      {cover?.photo_url ? (
        <img
          src={cover.photo_url}
          alt=""
          loading="lazy"
          decoding="async"
          className={cn(
            "size-full object-cover",
            faded && "opacity-50 grayscale",
          )}
        />
      ) : (
        <span
          aria-hidden
          className={cn(
            "flex size-full items-center justify-center",
            faded ? "opacity-25" : "opacity-60",
          )}
        >
          {createElement(cover ? categoryIcon(cover.category) : IconCpu, {
            className: "size-12",
            strokeWidth: 1.25,
          })}
        </span>
      )}
    </span>
  );
}

function StageMessage({
  req,
  stage,
  now,
}: {
  req: HardwareRequest;
  stage: HardwareStage;
  now: number;
}) {
  const minutes = req.pickup_by ? minutesUntil(req.pickup_by, now) : 0;
  const licenseHolder = req.members.find(
    (m) => m.user_id === req.license_user_id,
  );
  const needsTeamLicenses = req.lines.some(
    (l) => l.requires_team_licenses && l.approved > 0,
  );
  const teamLicensesHeld = req.members.some(
    (m) => m.license_collected_at && !m.license_returned_at,
  );

  switch (stage) {
    case "pending":
      return (
        <p className="text-sm font-light text-ink/65">
          Organizers are looking at it. Your whole team gets a notification and
          an email once it&apos;s decided.
        </p>
      );
    case "held":
      return (
        <div className="space-y-3">
          <div className="flex items-center gap-4">
            {/* The countdown is what a team checks at a glance. */}
            <div className="flex size-20 shrink-0 flex-col items-center justify-center border border-ink/10 bg-ink/5">
              <span className="text-3xl leading-none font-light text-ink tabular-nums">
                {minutes}
              </span>
              <span className="mt-1 text-[11px] font-light whitespace-nowrap text-ink/65">
                {minutes === 1 ? "minute" : "minutes"} left
              </span>
            </div>
            <div className="min-w-0">
              <h3 className="text-xl font-light tracking-tight text-ink">
                Pick up by {formatClock(req.pickup_by!)}
              </h3>
              <p className="mt-1 text-sm font-light text-ink/65">
                We&apos;re holding it at the hardware desk.
              </p>
            </div>
          </div>
          <p className="flex gap-2 bg-ink/5 p-3 text-sm font-light text-ink/85">
            <IconId
              className="mt-0.5 size-4 shrink-0 text-ink"
              strokeWidth={1.5}
            />
            {needsTeamLicenses
              ? `Some of this hardware needs every teammate's driver's license, so all ${req.members.length} of you come to the desk and each leave yours. You get them back once everything is returned.`
              : "One of you leaves a driver's license at the desk. You get it back once everything is returned."}
          </p>
        </div>
      );
    case "expired":
      return (
        <p className="text-sm font-light text-ink/65">
          Nobody picked it up within the hour, so the hold lapsed. Ask at the
          hardware desk, it may still be there.
        </p>
      );
    case "out":
      return (
        <p className="text-sm font-light text-ink/65">
          Return everything after judging
          {teamLicensesHeld
            ? " to get your team's licenses back."
            : licenseHolder
              ? ` to get ${memberName(licenseHolder)}'s license back.`
              : " to get your license back."}
        </p>
      );
    case "rejected":
      return (
        <p className="text-sm font-light text-ink/65">
          We couldn&apos;t lend this one. Check what&apos;s still available or
          ask at the hardware desk.
        </p>
      );
    default:
      return null;
  }
}

/** Ticks every 30 seconds while a hold can lapse, so countdowns stay true. */
function useClock(ticking: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!ticking) return;
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [ticking]);
  return now;
}

/** The one line a card has room for: what's next, or how it ended. */
function nextStep(
  req: HardwareRequest,
  stage: HardwareStage,
  now: number,
): string {
  switch (stage) {
    case "pending":
      return "Waiting for the desk to approve";
    case "held": {
      const minutes = minutesUntil(req.pickup_by!, now);
      return `Pick up by ${formatClock(req.pickup_by!)} · ${minutes} min left`;
    }
    case "expired":
      return "Ask at the hardware desk";
    case "out":
      return "Return everything after judging";
    case "returned":
      return req.returned_at
        ? `Returned ${formatClock(req.returned_at)}`
        : "All returned";
    case "rejected":
      return req.decision_note || "Ask at the hardware desk";
    case "cancelled":
      return "You cancelled this request";
  }
}

interface RequestCardProps {
  request: HardwareRequest;
  /** The catalog, for the items' photos. */
  items?: HardwareItem[];
  /** Opens the request's details. */
  onOpen: (request: HardwareRequest) => void;
}

/**
 * One hardware request as a print: a photo, what it is, a step bar and the
 * next thing to do. The rest opens from it.
 */
export const RequestCard = memo(function RequestCard({
  request,
  items = [],
  onOpen,
}: RequestCardProps) {
  const now = useClock(request.status === "approved");
  const stage = hardwareStage(request, now);
  const lines = request.lines.filter((l) => lineQuantity(l, stage) > 0);
  const [step, tone] = progress(request, stage);

  return (
    // Square corners and a bottom margin like the sides: .polaroid's own
    // radius and padding sit outside Tailwind's layers, hence the !s.
    <article className="polaroid flex h-full min-w-0 flex-col rounded-none! pb-3!">
      <button
        type="button"
        onClick={() => onOpen(request)}
        className="flex flex-1 flex-col text-left outline-none focus-visible:ring-2 focus-visible:ring-ink/40"
      >
        <RequestPhoto
          lines={lines}
          items={items}
          faded={FINISHED.includes(stage)}
        />
        <span className="mt-2.5 flex w-full items-center gap-1.5 px-0.5">
          <IconCpu
            className="size-4 shrink-0 opacity-60"
            strokeWidth={1.5}
            aria-hidden="true"
          />
          <span className="min-w-0 flex-1 truncate text-sm font-medium">
            {requestTitle(request)}
          </span>
          <span className="shrink-0 text-xs font-light opacity-60">
            {formatClock(request.created_at)}
          </span>
        </span>
        <span className="mt-2.5 block w-full px-0.5">
          <StepProgress
            steps={STEPS}
            current={step}
            label={STAGE_LABELS[stage]}
            tone={tone}
            names={false}
          />
        </span>
        {/* Pinned to the bottom, so stretched cards line up. */}
        <span className="mt-auto flex w-full items-center gap-1 px-0.5 pt-2.5 text-xs font-light text-ink/65">
          <span className="min-w-0 flex-1 truncate">
            {nextStep(request, stage, now)}
          </span>
          <IconChevronRight
            className="size-4 shrink-0 opacity-60"
            strokeWidth={1.5}
            aria-hidden="true"
          />
        </span>
      </button>
    </article>
  );
});

interface RequestDetailsProps {
  request: HardwareRequest;
  cancelling: boolean;
  onCancel: (id: string) => void;
}

/** Everything about a request, for its details sheet. */
export function RequestDetails({
  request,
  cancelling,
  onCancel,
}: RequestDetailsProps) {
  // The clock drives both the countdown and the flip to "Hold expired" once
  // it runs out, so the sheet never shows 0 minutes left.
  const now = useClock(request.status === "approved");
  const stage = hardwareStage(request, now);
  const lines = request.lines.filter((l) => lineQuantity(l, stage) > 0);
  // A lapsed hold still counts toward the open-request cap, so the team can
  // clear it to request again.
  const canCancel =
    stage === "pending" || stage === "held" || stage === "expired";
  const [step, tone] = progress(request, stage);

  return (
    <div className="flex flex-col">
      <StepProgress
        steps={STEPS}
        current={step}
        label={STAGE_LABELS[stage]}
        tone={tone}
      />

      <div className="mt-5">
        <StageMessage req={request} stage={stage} now={now} />
      </div>

      {request.decision_note && (
        <div className="mt-4 border border-ink/10 p-3">
          <p className="text-xs font-medium text-ink/55">Organizer note</p>
          <p className="mt-1 text-sm font-light whitespace-pre-line text-ink/85">
            {request.decision_note}
          </p>
        </div>
      )}

      <ul className="mt-5 divide-y divide-ink/10 border-y border-ink/10">
        {lines.map((line) => (
          <li
            key={line.item_id}
            className="flex items-center justify-between py-2.5 text-sm font-light"
          >
            <span className="text-ink">{line.name}</span>
            <span className="tabular-nums text-ink/65">
              {stage === "out" && !line.consumable && line.returned > 0
                ? `${line.returned} of ${line.checked_out} back`
                : `× ${lineQuantity(line, stage)}`}
            </span>
          </li>
        ))}
      </ul>

      <dl className="mt-4 space-y-1 text-xs font-light text-ink/55">
        <div className="flex gap-1">
          <dt>Team:</dt>
          <dd>{request.members.map(memberName).join(", ")}</dd>
        </div>
        <div className="flex gap-1">
          <dt>Requested:</dt>
          <dd>{formatClock(request.created_at)}</dd>
        </div>
      </dl>

      {canCancel && (
        <ConfirmDialog
          trigger={
            <Button
              type="button"
              variant="ghost"
              loading={cancelling}
              className="mt-4 h-11 self-start rounded-full px-0 text-sm font-light text-destructive hover:bg-transparent hover:text-destructive/80"
            >
              Cancel request
            </Button>
          }
          title="Cancel this request?"
          description={
            stage === "held"
              ? "The hardware we're holding goes back on the shelf for other teams."
              : stage === "expired"
                ? "This frees the slot so you can request again."
                : "Organizers won't review it. You can request again later."
          }
          cancelLabel="Keep it"
          confirmLabel="Cancel request"
          onConfirm={() => onCancel(request.id)}
        />
      )}
    </div>
  );
}
