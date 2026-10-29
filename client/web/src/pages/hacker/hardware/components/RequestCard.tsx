import { IconId } from "@tabler/icons-react";
import { memo, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { BADGE_COLORS } from "@/shared/lib/badge-colors";
import {
  formatClock,
  type HardwareRequest,
  type HardwareStage,
  hardwareStage,
  lineQuantity,
  memberName,
  minutesUntil,
  STAGE_LABELS,
} from "@/shared/lib/hardware";

import { PILL_BASE, TONE_STYLES } from "../../components/tones";
import { ConfirmDialog } from "./ConfirmDialog";

// Solid fills throughout: the frosted "info" pill is made for the sky-backed
// status cards and washes out on this flat card.
const STAGE_PILLS: Record<HardwareStage, string> = {
  pending: BADGE_COLORS.blue,
  held: TONE_STYLES.success,
  expired: TONE_STYLES.warning,
  out: "bg-tide text-white",
  returned: TONE_STYLES.neutral,
  rejected: TONE_STYLES.danger,
  cancelled: TONE_STYLES.neutral,
};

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
            <div className="flex size-20 shrink-0 flex-col items-center justify-center rounded-xl border border-ink/10 bg-ink/5">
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
          <p className="flex gap-2 rounded-lg bg-ink/5 p-3 text-sm font-light text-ink/85">
            <IconId
              className="mt-0.5 size-4 shrink-0 text-ink"
              strokeWidth={1.5}
            />
            One of you leaves a driver&apos;s license at the desk. You get it
            back once everything is returned.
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
          {licenseHolder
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

interface RequestCardProps {
  request: HardwareRequest;
  cancelling: boolean;
  onCancel: (id: string) => void;
}

export const RequestCard = memo(function RequestCard({
  request,
  cancelling,
  onCancel,
}: RequestCardProps) {
  // The clock drives both the countdown and the flip to "Hold expired" once
  // it runs out, so the card never shows 0 minutes left and a Cancel button.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (request.status !== "approved") return;
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [request.status]);

  const stage = hardwareStage(request, now);
  const lines = request.lines.filter((l) => lineQuantity(l, stage) > 0);
  const canCancel = stage === "pending" || stage === "held";

  return (
    <article className="min-w-0 rounded-xl border border-ink/10 bg-surface/40 p-5">
      <div className="flex items-center justify-between gap-2">
        <span className={`${PILL_BASE} ${STAGE_PILLS[stage]}`}>
          {STAGE_LABELS[stage]}
        </span>
        <span className="text-xs font-light text-ink/55">
          Requested {formatClock(request.created_at)}
        </span>
      </div>

      <div className="mt-4">
        <StageMessage req={request} stage={stage} now={now} />
      </div>

      {request.decision_note && (
        <div className="mt-3 rounded-lg border border-ink/10 p-3">
          <p className="text-xs font-medium text-ink/55">Organizer note</p>
          <p className="mt-1 text-sm font-light whitespace-pre-line text-ink/85">
            {request.decision_note}
          </p>
        </div>
      )}

      <ul className="mt-4 divide-y divide-ink/10 border-y border-ink/10">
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

      <p className="mt-3 text-xs font-light text-ink/55">
        Team: {request.members.map(memberName).join(", ")}
      </p>

      {canCancel && (
        <ConfirmDialog
          trigger={
            <Button
              type="button"
              variant="ghost"
              loading={cancelling}
              className="mt-3 h-11 rounded-full px-0 text-sm font-light text-destructive hover:bg-transparent hover:text-destructive/80"
            >
              Cancel request
            </Button>
          }
          title="Cancel this request?"
          description={
            stage === "held"
              ? "The hardware we're holding goes back on the shelf for other teams."
              : "Organizers won't review it. You can request again later."
          }
          cancelLabel="Keep it"
          confirmLabel="Cancel request"
          onConfirm={() => onCancel(request.id)}
        />
      )}
    </article>
  );
});
