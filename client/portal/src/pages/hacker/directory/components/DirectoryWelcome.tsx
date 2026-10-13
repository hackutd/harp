import { useEffect, useRef, useState } from "react";

import { fireAcceptedConfetti } from "@/components/confetti";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { fetchHackathonConfig } from "@/pages/hacker/dashboard/api";

import { markDirectoryWelcomed } from "../api";
import { useDirectoryStore } from "../store";

interface DirectoryWelcomeProps {
  onShowAround: () => void;
}

/**
 * The thank-you a hacker sees the first time they open the directory, right
 * after RSVPing or on their next visit if they RSVPed before it existed.
 * Seen is stored on the server, so it shows once across devices.
 */
export function DirectoryWelcome({ onShowAround }: DirectoryWelcomeProps) {
  const status = useDirectoryStore((s) => s.status);
  const markWelcomed = useDirectoryStore((s) => s.markWelcomed);
  const open = !!status && !status.preview && !status.welcomed;
  const [hackathon, setHackathon] = useState("the hackathon");
  const fired = useRef(false);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void fetchHackathonConfig(controller.signal).then((res) => {
      if (res.data?.hackathon_name) setHackathon(res.data.hackathon_name);
    });
    if (!fired.current) {
      fired.current = true;
      void fireAcceptedConfetti();
    }
    return () => controller.abort();
  }, [open]);

  const close = (tour: boolean) => {
    markWelcomed();
    void markDirectoryWelcomed();
    if (tour) onShowAround();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close(false)}>
      <DialogContent className="flex max-w-lg flex-col gap-6 rounded-2xl p-7 sm:max-w-lg sm:p-9">
        <div>
          <p className="text-sm font-semibold text-ink">
            You&apos;re confirmed
          </p>
          <DialogTitle className="mt-2 text-3xl font-light tracking-tight sm:text-4xl">
            Thank you for RSVPing
          </DialogTitle>
          <DialogDescription className="mt-4 text-lg leading-relaxed font-light text-ink/90">
            {hackathon} is only what it is because of the hackers who show up.
            We truly appreciate you.
          </DialogDescription>
        </div>
        <div className="border-t border-ink/10 pt-6">
          <h3 className="text-xl font-normal tracking-tight text-ink">
            Welcome to the directory
          </h3>
          <p className="mt-2 text-base leading-relaxed font-light text-ink/70">
            Meet everyone else who&apos;s coming. Set up your card, find people
            to build with, and connect to swap Discords before the weekend.
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <Button
            className="h-11 rounded-full bg-tide text-white hover:bg-tide-hover"
            onClick={() => close(true)}
          >
            Show me around
          </Button>
          <Button
            variant="outline"
            className="h-11 rounded-full border-ink/15 bg-transparent"
            onClick={() => close(false)}
          >
            Maybe later
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
