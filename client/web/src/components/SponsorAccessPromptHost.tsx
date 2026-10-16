import { useEffect } from "react";

import { SponsorAccessDialog } from "@/components/SponsorAccessDialog";
import { useSponsorOfferDialogStore, useUserStore } from "@/shared/stores";

/**
 * Opens the sponsor access offer when a hacker whose email has been granted
 * sponsor access signs in. Each grant is offered until the hacker declines
 * it; a fresh grant (a new access id) is offered again.
 */
export function SponsorAccessPromptHost() {
  const offerId = useUserStore((s) => s.user?.sponsorAccess?.id ?? null);
  const declinedId = useSponsorOfferDialogStore((s) => s.declinedId);
  const setOpen = useSponsorOfferDialogStore((s) => s.setOpen);

  useEffect(() => {
    if (offerId && offerId !== declinedId) setOpen(true);
  }, [offerId, declinedId, setOpen]);

  return <SponsorAccessDialog />;
}
