import { useEffect, useRef, useState } from "react";

import { fireAcceptedConfetti, PARTY_COLORS } from "@/components/confetti";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { fetchHackathonConfig } from "@/pages/hacker/dashboard/api";
import { useUserStore } from "@/shared/stores";

import { markDirectoryWelcomed } from "../api";
import { useDirectoryStore } from "../store";

interface DirectoryWelcomeProps {
  /** Reopens it after it's been seen, from "Take the tour again". */
  replay?: boolean;
  onShowAround: () => void;
  onClose?: () => void;
}

/**
 * What someone sees the first time they open the directory: confetti, a
 * thank-you for RSVPing (not for sponsors), then the welcome. Seen is stored
 * on the server, so it shows once across devices.
 */
export function DirectoryWelcome({
  replay = false,
  onShowAround,
  onClose,
}: DirectoryWelcomeProps) {
  const status = useDirectoryStore((s) => s.status);
  const markWelcomed = useDirectoryStore((s) => s.markWelcomed);
  const open = replay || (!!status && !status.welcomed);
  // Sponsors didn't RSVP, so they skip the thank-you; everyone else sees what hackers see.
  const sponsor = useUserStore((s) => s.user?.role) === "sponsor";
  const [hackathon, setHackathon] = useState("the hackathon");
  const fired = useRef(false);

  useEffect(() => {
    if (!open) return;
    if (!fired.current) {
      fired.current = true;
      void fireAcceptedConfetti(PARTY_COLORS);
    }
    if (sponsor) return;
    const controller = new AbortController();
    void fetchHackathonConfig(controller.signal).then((res) => {
      if (res.data?.hackathon_name) setHackathon(res.data.hackathon_name);
    });
    return () => controller.abort();
  }, [open, sponsor]);

  const close = (tour: boolean) => {
    if (!replay) {
      markWelcomed();
      void markDirectoryWelcomed();
    }
    fired.current = false;
    onClose?.();
    if (tour) onShowAround();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close(false)}>
      <DialogContent className="flex max-w-lg flex-col gap-6 rounded-2xl p-7 sm:max-w-lg sm:p-9">
        {!sponsor && (
          <div>
            <p className="text-sm font-semibold text-ink">
              You&apos;re confirmed
            </p>
            <h2 className="mt-2 text-2xl font-light tracking-tight sm:text-3xl">
              Thank you for RSVPing
            </h2>
            <p className="mt-4 text-lg leading-relaxed font-light text-ink/90">
              {hackathon} is only what it is because of the hackers who show up.
              We truly appreciate you.
            </p>
          </div>
        )}
        <div className="border-t border-ink/10 pt-6 first:border-0 first:pt-0">
          <DialogTitle className="text-xl font-normal tracking-tight text-ink">
            Welcome to the directory
          </DialogTitle>
          <DialogDescription className="mt-2 text-base leading-relaxed font-light text-ink/70">
            {sponsor
              ? "Meet the hackers who are coming. Set up your card, find people by skill and interest, and connect to swap contacts."
              : "Meet everyone else who's coming. Set up your card, find people to build with, start a team, and connect to swap Discords before the weekend. Organizers and sponsors are here too; look for their badges."}
          </DialogDescription>
        </div>
        {/* No tour on phones; Explore explains its gestures itself. */}
        <div className="flex flex-col gap-2">
          <Button
            className="h-11 rounded-full bg-tide text-white hover:bg-tide-hover max-md:hidden"
            onClick={() => close(true)}
          >
            Show me around
          </Button>
          <Button
            variant="outline"
            className="h-11 rounded-full border-ink/15 bg-transparent max-md:hidden"
            onClick={() => close(false)}
          >
            Maybe later
          </Button>
          <Button
            className="h-11 rounded-full bg-tide text-white hover:bg-tide-hover md:hidden"
            onClick={() => close(false)}
          >
            Get started
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
