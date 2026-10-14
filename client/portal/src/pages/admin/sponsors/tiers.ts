import type { Sponsor } from "./types";

/**
 * Every tier an admin can pick: the saved order first, then tiers sponsors
 * use that the order doesn't list yet (the public site shows those last).
 */
export function tierOptions(tierOrder: string[], sponsors: Sponsor[]) {
  const options = [...tierOrder];
  for (const { tier } of sponsors) {
    const name = tier.trim();
    if (name && !options.includes(name)) options.push(name);
  }
  return options;
}

/** Title and Platinum get on-site interviews by name (CanInterviewOnsite in Go). */
export function hasOnsiteInterviews(tier: string) {
  return /^(title|platinum)$/i.test(tier.trim());
}

/**
 * What moving sponsors from one tier name to another does to their on-site
 * interviews, or null when it changes nothing.
 */
export function onsiteWarning(from: string, to: string): string | null {
  const had = hasOnsiteInterviews(from);
  const has = hasOnsiteInterviews(to);
  if (had && !has) {
    return `${from.trim()} sponsors get on-site interviews because of the tier name. Under "${to.trim() || "another tier"}" they lose them, unless their sponsor access has the on-site interviews offer.`;
  }
  if (!had && has) {
    return `${to.trim()} sponsors get on-site interviews automatically.`;
  }
  return null;
}
