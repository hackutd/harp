import { IconId } from "@tabler/icons-react";
import { memo, useEffect, useState } from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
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

import { pillClass, type Tone } from "../../components/tones";

const STAGE_TONES: Record<HardwareStage, Tone> = {
  pending: "info",
  held: "success",
  expired: "warning",
  out: "info",
  returned: "neutral",
  rejected: "danger",
  cancelled: "neutral",
};

function StageMessage({
  req,
  stage,
}: {
  req: HardwareRequest;
  stage: HardwareStage;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (stage !== "held") return;
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [stage]);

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
        <div className="space-y-2">
          <h3 className="text-xl font-light tracking-tight text-ink">
            Pick up by {formatClock(req.pickup_by!)}
          </h3>
          <p className="text-sm font-light text-ink/65">
            {minutesUntil(req.pickup_by!, now)} minutes left. We&apos;re holding
            it at the hardware desk.
          </p>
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
          Return everything before judging
          {licenseHolder
            ? ` to get ${memberName(licenseHolder)}'s license back.`
            : " to get your license back."}
        </p>
      );
    case "rejected":
      return (
        <p className="text-sm font-light text-ink/65">
          {req.decision_note ||
            "We couldn't lend this one. Check what's still available or ask at the hardware desk."}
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
  const stage = hardwareStage(request);
  const lines = request.lines.filter((l) => lineQuantity(l, stage) > 0);
  const canCancel = stage === "pending" || stage === "held";

  return (
    <article className="rounded-xl border border-ink/10 bg-surface p-5">
      <div className="flex items-center justify-between gap-2">
        <span className={pillClass(STAGE_TONES[stage])}>
          {STAGE_LABELS[stage]}
        </span>
        <span className="text-xs font-light text-ink/55">
          Requested {formatClock(request.created_at)}
        </span>
      </div>

      <div className="mt-4">
        <StageMessage req={request} stage={stage} />
      </div>

      {stage === "held" && request.decision_note && (
        <p className="mt-3 text-sm font-light text-ink/85">
          {request.decision_note}
        </p>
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
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              loading={cancelling}
              className="mt-3 h-11 rounded-full px-0 text-sm font-light text-ink/65 hover:bg-transparent hover:text-ink"
            >
              Cancel request
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Cancel this request?</AlertDialogTitle>
              <AlertDialogDescription>
                {stage === "held"
                  ? "The hardware we're holding goes back on the shelf for other teams."
                  : "Organizers won't review it. You can request again later."}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep it</AlertDialogCancel>
              <AlertDialogAction onClick={() => onCancel(request.id)}>
                Cancel request
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </article>
  );
});
