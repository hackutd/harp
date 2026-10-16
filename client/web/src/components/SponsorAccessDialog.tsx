import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useSponsorOfferDialogStore, useUserStore } from "@/shared/stores";

/**
 * Offers a hacker the sponsor portal their email has been granted access to.
 * Rendered once by the hacker layout; opened by SponsorAccessPromptHost at
 * sign-in and by the Profile page's Sponsor Portal row. Closing it any way
 * other than switching counts as declining this grant.
 */
export function SponsorAccessDialog() {
  const offer = useUserStore((s) => s.user?.sponsorAccess ?? null);
  const switchToSponsor = useUserStore((s) => s.switchToSponsor);
  const open = useSponsorOfferDialogStore((s) => s.open);
  const decline = useSponsorOfferDialogStore((s) => s.decline);
  const [switching, setSwitching] = useState(false);

  if (!offer) return null;

  const handleOpenChange = (next: boolean) => {
    if (!next && !switching) decline(offer.id);
  };

  const handleSwitch = async () => {
    setSwitching(true);
    try {
      // On success the user is now a sponsor, so the hacker guard sends them
      // to /sponsor and this dialog unmounts with the layout.
      await switchToSponsor();
    } finally {
      setSwitching(false);
    }
  };

  const ends = new Date(offer.expiresAt).toLocaleDateString(undefined, {
    month: "long",
    day: "numeric",
  });

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="flex max-w-xs flex-col rounded-xl p-5 sm:max-w-xs">
        <DialogHeader>
          <DialogTitle className="font-normal">
            Recruiting for {offer.sponsorName}?
          </DialogTitle>
          <DialogDescription>
            Your email has sponsor access for {offer.sponsorName} until {ends}.
            Switch over to browse applicants who opted in to sharing with
            sponsors.
          </DialogDescription>
        </DialogHeader>

        <p className="text-sm text-muted-foreground">
          While you are a sponsor you will not be able to see or edit your own
          hackathon application. An organizer can switch you back.
        </p>

        <div className="flex flex-col gap-2">
          <Button
            type="button"
            className="w-full rounded-full"
            loading={switching}
            onClick={() => {
              void handleSwitch();
            }}
          >
            Switch to sponsor portal
          </Button>
          <Button
            type="button"
            variant="outline"
            className="w-full rounded-full"
            disabled={switching}
            onClick={() => decline(offer.id)}
          >
            Stay as hacker
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
