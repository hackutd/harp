import type { ApplicationStatus, RSVPStatus } from "@/types";

import { pillClass } from "./tones";

/** The ways a spot ends without the hacker attending; each is final for them. */
export type GivenUpRSVPStatus = Extract<
  RSVPStatus,
  "declined" | "forfeited" | "withdrawn"
>;

export const GIVEN_UP_RSVP: Record<
  GivenUpRSVPStatus,
  { pill: string; title: string; message: string; travel: string }
> = {
  declined: {
    pill: "Spot declined",
    title: "RSVP received",
    message:
      "You've declined your spot. Sorry you can't make it — we hope to see you next time!",
    travel: "you declined your spot",
  },
  forfeited: {
    pill: "RSVP expired",
    title: "Your RSVP expired",
    message:
      "You didn't RSVP in time, so your spot was released. If something kept you from responding, reach out to the organizing team.",
    travel: "your RSVP expired",
  },
  withdrawn: {
    pill: "RSVP withdrawn",
    title: "RSVP withdrawn",
    message:
      "You've withdrawn your RSVP, so you can no longer attend the event. If this was a mistake, reach out to the organizing team.",
    travel: "you withdrew your RSVP",
  },
};

export function isGivenUpRSVP(status: RSVPStatus): status is GivenUpRSVPStatus {
  return Object.prototype.hasOwnProperty.call(GIVEN_UP_RSVP, status);
}

export const STATUS_LABELS: Record<ApplicationStatus, string> = {
  draft: "In progress",
  submitted: "Under review",
  accepted: "Accepted",
  rejected: "Not accepted",
  waitlisted: "Waitlisted",
};

export const STATUS_MESSAGES: Record<ApplicationStatus, string> = {
  draft: "Your application is saved as a draft. Submit it when you're ready.",
  submitted:
    "Your application has been submitted and is under review. We'll notify you once a decision is made.",
  accepted: "Congratulations! Your application has been accepted.",
  rejected:
    "Thank you for applying. Unfortunately, we cannot accept your application at this time.",
  waitlisted:
    "Your application is on the waitlist. We'll notify you if a spot becomes available.",
};

// Pre-decision states stay inside the palette; only outcomes take a status
// colour.
export const STATUS_PILL_CLASSES: Record<ApplicationStatus, string> = {
  draft: pillClass("neutral"),
  submitted: pillClass("info"),
  accepted: pillClass("success"),
  rejected: pillClass("danger"),
  waitlisted: pillClass("warning"),
};
