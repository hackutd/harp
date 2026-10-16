import type { SponsorApplicant } from "./types";

/** Full name, or the email when the name was never filled in. */
export function applicantName(applicant: SponsorApplicant): string {
  return (
    [applicant.first_name, applicant.last_name].filter(Boolean).join(" ") ||
    applicant.email
  );
}
