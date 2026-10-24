import {
  IconChevronsLeft,
  IconChevronsRight,
  IconUserCheck,
} from "@tabler/icons-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";

import { exploreIntroSeen, markExploreIntroSeen } from "../utils";

const STEPS = [
  { icon: IconChevronsLeft, text: "Swipe left to see the next person." },
  {
    icon: IconChevronsRight,
    text: "Tap or swipe right to see their whole card and connect, with an optional note.",
  },
  {
    icon: IconUserCheck,
    text: "People you're connected with are left out, so everyone here is someone new.",
  },
];

interface ExploreIntroProps {
  ready: boolean;
  /** Reopens it after it's been seen, from the info button. */
  replay?: boolean;
  onClose?: () => void;
}

/** A one-time rundown of the gestures, the first time someone opens Explore. */
export function ExploreIntro({
  ready,
  replay = false,
  onClose,
}: ExploreIntroProps) {
  const [dismissed, setDismissed] = useState(false);

  const close = () => {
    markExploreIntroSeen();
    setDismissed(true);
    onClose?.();
  };

  return (
    <Dialog
      open={replay || (ready && !dismissed && !exploreIntroSeen())}
      onOpenChange={(o) => !o && close()}
    >
      <DialogContent className="flex max-w-[calc(100%-3rem)] flex-col gap-6 rounded-2xl p-6 sm:max-w-sm">
        <div>
          <DialogTitle className="text-2xl font-light tracking-tight">
            How Explore works
          </DialogTitle>
          <DialogDescription className="mt-2 text-sm font-light text-ink/65">
            One person at a time, so you can meet everyone who&apos;s coming.
          </DialogDescription>
        </div>
        <ul className="flex flex-col gap-4">
          {STEPS.map(({ icon: Icon, text }) => (
            <li key={text} className="flex items-start gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-ink/10 text-ink">
                <Icon className="size-5" strokeWidth={1.5} />
              </span>
              <span className="pt-2 text-sm font-light text-ink/85">
                {text}
              </span>
            </li>
          ))}
        </ul>
        <Button
          className="h-11 rounded-full bg-tide text-white hover:bg-tide-hover"
          onClick={close}
        >
          Got it
        </Button>
      </DialogContent>
    </Dialog>
  );
}
