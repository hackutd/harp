import {
  IconChevronRight,
  IconConfetti,
  IconRefresh,
} from "@tabler/icons-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router";

import { Button } from "@/components/ui/button";
import { isSolo } from "@/shared/lib/teams";
import { cn } from "@/shared/lib/utils";
import { useAcceptanceTicketStore } from "@/shared/stores";
import type { Application } from "@/types";

import { useTeamStore } from "../team/store";
import {
  GIVEN_UP_RSVP,
  isGivenUpRSVP,
  STATUS_LABELS,
  STATUS_MESSAGES,
  STATUS_PILL_CLASSES,
} from "./applicationStatus";
import { ticketFor, useAcceptanceTicketOnce } from "./ticket";
import { pillClass, type Tone } from "./tones";

function formatUSD(cents: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  }).format(cents / 100);
}

interface TravelCard {
  pill: string;
  tone: Tone;
  message: string;
  /** Approved reimbursement amount, surfaced to motivate completing the RSVP/travel form. */
  amountCents?: number | null;
  /** Show the "Complete your travel form" CTA linking to /app/travel-rsvp. */
  showTravelForm?: boolean;
  /** When set, the whole card is a link to review the submitted travel details. */
  linkTo?: string;
}

// Travel reimbursement card copy, shown only to accepted hackers who opted in.
// Travel is decided independently of the application, so before acceptance
// (including on the waitlist) any travel status — even "under review" — is
// worse than saying nothing. Once travel is approved, the card follows the travel
// RSVP (proof of travel) state.
function travelCardContent(application: Application): TravelCard | null {
  if (application.travel_status === "not_requested") {
    return null;
  }

  const underReview: TravelCard = {
    pill: "Travel under review",
    tone: "neutral",
    message:
      "We're reviewing your travel reimbursement request. You'll see the decision here once it's made.",
  };

  if (application.status !== "accepted") {
    return null;
  }

  switch (application.travel_status) {
    case "pending":
      return underReview;
    case "rejected":
      return {
        pill: "Travel not approved",
        tone: "danger",
        message:
          "We couldn't approve your travel reimbursement request this time. This doesn't affect your application decision.",
      };
    default:
      break;
  }

  // A spot given up is final, so there is no "claim it now" path left and
  // nothing to reimburse, even if travel details were already submitted —
  // say so instead of pointing at an RSVP the hacker can no longer submit.
  if (isGivenUpRSVP(application.rsvp_status)) {
    return {
      pill: "Travel approved",
      tone: "neutral",
      message: `Your travel reimbursement was approved, but ${GIVEN_UP_RSVP[application.rsvp_status].travel}, so there's nothing left to reimburse. If this was a mistake, reach out to the organizing team.`,
    };
  }
  // Approved: the next step is the travel RSVP form.
  if (application.travel_rsvp_status === "confirmed") {
    return {
      pill: "Travel details submitted",
      tone: "success",
      message:
        "We received your travel details and receipts. The organizing team will follow up about your reimbursement.",
      amountCents: application.travel_approved_amount_cents,
      linkTo: "/app/travel-rsvp",
    };
  }
  if (application.travel_rsvp_status === "declined") {
    return {
      pill: "Reimbursement declined",
      tone: "neutral",
      message:
        "You've declined the travel reimbursement. See you at the event!",
    };
  }
  if (application.rsvp_status !== "confirmed") {
    return {
      pill: "Travel approved",
      tone: "success",
      message:
        "Your travel reimbursement was approved! Claim your spot first, then complete the travel form with your travel details and receipts.",
      amountCents: application.travel_approved_amount_cents,
    };
  }
  return {
    pill: "Travel approved",
    tone: "success",
    message:
      "Your travel reimbursement was approved! Complete the travel form with your travel details, ticket receipts, and payment info.",
    amountCents: application.travel_approved_amount_cents,
    showTravelForm: true,
  };
}

interface ApplicationStatusCardsProps {
  application: Application;
  onRefreshWalkInQueue?: () => Promise<void>;
}

/**
 * The application decision card cluster shared by the dashboard and the status
 * page: the status card (tappable once submitted, opening the full
 * submission), the one-time acceptance ticket, the RSVP state, and the
 * travel reimbursement card.
 */
export function ApplicationStatusCards({
  application,
  onRefreshWalkInQueue,
}: ApplicationStatusCardsProps) {
  const navigate = useNavigate();
  const soloTeam = useTeamStore(
    (s) => !!s.data && s.data.invites.length === 0 && isSolo(s.data.team),
  );
  const playTicket = useAcceptanceTicketStore((s) => s.play);
  const [refreshing, setRefreshing] = useState(false);
  useAcceptanceTicketOnce(application);

  const travelCard = travelCardContent(application);
  const travelLink = travelCard?.linkTo;
  const walkInQueue =
    application.status === "waitlisted" ? application.walk_in_queue : null;
  const checkedIn =
    application.status === "accepted" && !!application.checked_in;
  // Drafts have nothing submitted to review yet — the card stays static.
  const canViewSubmission = application.status !== "draft";

  const statusCardShell =
    "hacker-application-card rounded-xl bg-surface p-5 text-ink";

  const refreshWalkInQueue = async () => {
    if (!onRefreshWalkInQueue) return;
    setRefreshing(true);
    try {
      await onRefreshWalkInQueue();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <>
      {/* Status card — tappable once submitted, opening the full submission.
          The tap target is a button stretched under the content, so the
          replay button can sit inside the card without nesting buttons. */}
      {canViewSubmission ? (
        <div
          className={`${statusCardShell} group relative flex w-full items-center justify-between gap-4 transition-colors hover:bg-surface-2`}
        >
          <button
            type="button"
            aria-label="View your application"
            onClick={() => navigate("/app/application")}
            className="absolute inset-0 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          />
          <div>
            <span className={STATUS_PILL_CLASSES[application.status]}>
              {walkInQueue
                ? "Walk-in"
                : checkedIn
                  ? "Checked in"
                  : STATUS_LABELS[application.status]}
            </span>
            <h2 className="mt-3 text-xl font-light tracking-tight">
              {walkInQueue ? "Walk-in queue" : "Application status"}
            </h2>
            <p className="mt-2 text-sm font-light text-ink/75">
              {walkInQueue ? (
                <>
                  Stay within 10 minutes of check-in. We&apos;ll email you when
                  it&apos;s your turn.
                </>
              ) : checkedIn ? (
                <>
                  You&apos;re checked in. Welcome, and happy hacking!
                  {application.meal_group &&
                    ` Your meal group is ${application.meal_group}.`}
                </>
              ) : (
                STATUS_MESSAGES[application.status]
              )}
            </p>
            {walkInQueue && (
              <div className="mt-4 rounded-lg bg-ink/[0.03] p-4">
                <div className="flex items-start justify-between">
                  <p className="text-[11px] font-medium text-ink/55">
                    Your spot
                  </p>
                  {onRefreshWalkInQueue && (
                    <button
                      type="button"
                      aria-label="Refresh my spot"
                      disabled={refreshing}
                      onClick={() => void refreshWalkInQueue()}
                      className="relative z-10 -mr-1 -mt-1 inline-flex size-7 items-center justify-center rounded-full text-ink/55 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50"
                    >
                      <IconRefresh
                        className={cn(
                          "size-4",
                          refreshing &&
                            "animate-spin motion-reduce:animate-none",
                        )}
                        strokeWidth={1.5}
                      />
                    </button>
                  )}
                </div>
                <div className="mt-1 flex items-baseline gap-2">
                  <p className="text-2xl font-light tracking-tight text-ink">
                    #{walkInQueue.position}
                  </p>
                  <p className="text-sm font-light text-ink/55">
                    of {walkInQueue.length} in line
                  </p>
                </div>
              </div>
            )}
            {!!application.jury_tables?.length && (
              <div className="mt-4 rounded-lg bg-ink/[0.03] p-4">
                <p className="text-[11px] font-medium text-ink/55">
                  {application.jury_tables.length > 1
                    ? "Your judging tables"
                    : "Your judging table"}
                </p>
                {application.jury_tables.map((t) => (
                  <div key={t.table} className="mt-1 flex items-baseline gap-2">
                    <p className="text-2xl font-light tracking-tight text-ink">
                      Table {t.table}
                    </p>
                    {t.project && (
                      <p className="min-w-0 truncate text-sm font-light text-ink/55">
                        {t.project}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
            {application.status === "accepted" && (
              <button
                type="button"
                onClick={() => playTicket(ticketFor(application))}
                className="group/replay relative mt-3 inline-flex items-center gap-1.5 text-sm font-normal text-ink outline-none"
              >
                <IconConfetti className="size-4" strokeWidth={1.5} />
                {/* Underline sweeps in from the left on hover and focus. */}
                <span className="relative after:absolute after:inset-x-0 after:-bottom-0.5 after:h-px after:origin-left after:scale-x-0 after:bg-current after:transition-transform after:duration-300 after:ease-out group-hover/replay:after:scale-x-100 group-focus-visible/replay:after:scale-x-100 motion-reduce:after:transition-none">
                  Replay animation
                </span>
              </button>
            )}
          </div>
          <IconChevronRight
            className="pointer-events-none size-5 shrink-0 text-ink transition-transform group-hover:translate-x-1"
            strokeWidth={1.75}
          />
        </div>
      ) : (
        <div className={statusCardShell}>
          <span className={STATUS_PILL_CLASSES[application.status]}>
            {STATUS_LABELS[application.status]}
          </span>
          <h2 className="mt-3 text-xl font-light tracking-tight">
            Application status
          </h2>
          <p className="mt-2 text-sm font-light text-ink/75">
            {STATUS_MESSAGES[application.status]}
          </p>
        </div>
      )}

      {/* Promoted walk-ins skip the RSVP and go straight to check-in. Once
          checked in, neither prompt has anything left to ask. */}
      {application.status === "accepted" &&
        !checkedIn &&
        (application.promoted_walk_in ? (
          <div className={`mt-4 ${statusCardShell}`}>
            <p className="text-sm font-normal text-ink">Head to check-in</p>
            <p className="mt-1 text-xs font-light text-ink/55">
              Show the QR code on your Scan tab at the check-in desk.
            </p>
            <Button
              onClick={() => navigate("/app/scan")}
              className="mt-4 h-12 w-full rounded-full bg-tide text-sm font-normal text-white hover:bg-tide-hover"
            >
              Open my QR code
            </Button>
          </div>
        ) : (
          <>
            {application.rsvp_status === "pending" && (
              <div className={`mt-4 ${statusCardShell}`}>
                <p className="text-sm font-normal text-ink">Claim your spot</p>
                <p className="mt-1 text-xs font-light text-ink/55">
                  Confirm you&apos;re coming so we can save you a seat.
                </p>
                <Button
                  onClick={() => navigate("/app/rsvp")}
                  className="mt-4 h-12 w-full rounded-full bg-tide text-sm font-normal text-white hover:bg-tide-hover"
                >
                  RSVP to claim your spot
                </Button>
              </div>
            )}
            {application.rsvp_status === "confirmed" && (
              <>
                <button
                  type="button"
                  onClick={() => navigate("/app/rsvp")}
                  className={`${statusCardShell} group mt-4 flex w-full items-center justify-between gap-4 text-left transition-colors hover:bg-surface-2`}
                >
                  <span className="block">
                    <span className={pillClass("success")}>Spot claimed</span>
                    <span className="mt-3 block text-sm font-light text-ink/65">
                      Your RSVP is confirmed. We can&apos;t wait to see you at
                      the event!
                    </span>
                  </span>
                  <IconChevronRight
                    className="size-5 shrink-0 text-ink transition-transform group-hover:translate-x-1"
                    strokeWidth={1.75}
                  />
                </button>
                {/* Waiting invites get their own cards on the dashboard. */}
                {soloTeam && (
                  <Link
                    to="/app/profile?editTeam=1#team"
                    className="group mt-3 flex w-fit items-center gap-1 text-sm font-light text-ink/75 hover:text-ink"
                  >
                    Next: form your team
                    <IconChevronRight
                      className="size-4 transition-transform group-hover:translate-x-0.5"
                      strokeWidth={1.75}
                    />
                  </Link>
                )}
              </>
            )}
            {isGivenUpRSVP(application.rsvp_status) && (
              <div className={`mt-4 ${statusCardShell}`}>
                <span className={pillClass("neutral")}>
                  {GIVEN_UP_RSVP[application.rsvp_status].pill}
                </span>
                <p className="mt-3 text-sm font-light text-ink/65">
                  {GIVEN_UP_RSVP[application.rsvp_status].message}
                </p>
              </div>
            )}
          </>
        ))}

      {/* Travel reimbursement: reviewed separately from the application */}
      {travelCard &&
        (travelLink ? (
          <button
            type="button"
            onClick={() => navigate(travelLink)}
            className={`${statusCardShell} group mt-4 flex w-full items-center justify-between gap-4 text-left transition-colors hover:bg-surface-2`}
          >
            <span className="block flex-1">
              <span className={pillClass(travelCard.tone)}>
                {travelCard.pill}
              </span>
              <span className="mt-3 block text-sm font-light text-ink/65">
                {travelCard.message}
              </span>
              {travelCard.amountCents != null && (
                <span className="mt-4 block rounded-lg bg-ink/[0.03] p-4">
                  <span className="block text-[11px] font-medium text-ink/55">
                    Approved amount
                  </span>
                  <span className="mt-1 block text-2xl font-light tracking-tight text-ink">
                    {formatUSD(travelCard.amountCents)}
                  </span>
                </span>
              )}
            </span>
            <IconChevronRight
              className="size-5 shrink-0 text-ink transition-transform group-hover:translate-x-1"
              strokeWidth={1.75}
            />
          </button>
        ) : (
          <div className={`mt-4 ${statusCardShell}`}>
            <span className={pillClass(travelCard.tone)}>
              {travelCard.pill}
            </span>
            <h2 className="mt-3 text-sm font-normal text-ink">
              Travel reimbursement
            </h2>
            <p className="mt-1 text-sm font-light text-ink/65">
              {travelCard.message}
            </p>
            {travelCard.amountCents != null && (
              <div className="mt-4 rounded-lg bg-ink/[0.03] p-4">
                <p className="text-[11px] font-medium text-ink/55">
                  Approved amount
                </p>
                <p className="mt-1 text-2xl font-light tracking-tight text-ink">
                  {formatUSD(travelCard.amountCents)}
                </p>
              </div>
            )}
            {travelCard.showTravelForm && (
              <Button
                onClick={() => navigate("/app/travel-rsvp")}
                className="mt-4 h-12 w-full rounded-full bg-tide text-sm font-normal text-white hover:bg-tide-hover"
              >
                Complete your travel form
              </Button>
            )}
          </div>
        ))}
    </>
  );
}
