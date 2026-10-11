import { IconBriefcase } from "@tabler/icons-react";

import { cn } from "@/shared/lib/utils";
import { useSponsorOfferDialogStore, useUserStore } from "@/shared/stores";

interface SponsorPortalButtonProps {
  className?: string;
}

/**
 * Renders a row that reopens the sponsor access offer, but only for a hacker
 * whose email has active sponsor access. Returns null for everyone else.
 *
 * Styled to match the list rows on the Profile page, like AdminPortalButton.
 * This is how a hacker who declined the sign-in prompt switches later.
 */
export function SponsorPortalButton({ className }: SponsorPortalButtonProps) {
  const offer = useUserStore((s) => s.user?.sponsorAccess ?? null);
  const setOpen = useSponsorOfferDialogStore((s) => s.setOpen);

  if (!offer) return null;

  return (
    <section className={className}>
      <h2 className="mb-2 text-sm font-light text-ink/65">Sponsor</h2>
      <div
        className={cn(
          "divide-y divide-ink/10 overflow-hidden rounded-xl bg-surface",
          "theme-light:border theme-light:border-ink/10",
        )}
      >
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex min-h-15 w-full items-center gap-3 px-5 py-3.5 text-left transition-colors outline-none hover:bg-surface-2 focus-visible:bg-surface-2"
        >
          <IconBriefcase className="size-4.5 text-ink" strokeWidth={1.5} />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-sm font-normal text-ink">Sponsor Portal</span>
            <span className="truncate text-xs font-light text-ink/65">
              Switch to recruit for {offer.sponsorName}
            </span>
          </span>
        </button>
      </div>
    </section>
  );
}
