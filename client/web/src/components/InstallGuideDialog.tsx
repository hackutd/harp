import { IconBrandAndroid, IconBrandApple } from "@tabler/icons-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { InstallPlatform } from "@/shared/install";
import { cn } from "@/shared/lib/utils";

interface GuideStep {
  src: string;
  caption: string;
}

const IOS_STEPS: GuideStep[] = [
  {
    src: "/install-guide/ios-step-1.webp",
    caption: "Tap the \u2022\u2022\u2022 button next to the address bar",
  },
  {
    src: "/install-guide/ios-step-2.webp",
    caption: 'Tap "Share"',
  },
  {
    src: "/install-guide/ios-step-3.webp",
    caption: 'Tap "View More"',
  },
  {
    src: "/install-guide/ios-step-4.webp",
    caption: 'Tap "Add to Home Screen"',
  },
  {
    src: "/install-guide/ios-step-5.webp",
    caption: 'Tap "Add" and the app will appear on your home screen',
  },
];

export interface InstallGuideDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  platform?: InstallPlatform;
  /** Opens Chrome's native install sheet; set once the browser offers one. */
  onInstall?: () => void;
}

export function InstallGuideDialog({
  open,
  onOpenChange,
  platform,
  onInstall,
}: InstallGuideDialogProps) {
  const [step, setStep] = useState(0);

  // Android installs from one tap on Chrome's own sheet, or its menu when
  // Chrome hasn't offered the sheet yet — the iPhone walkthrough doesn't apply.
  if (platform === "android") {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="flex max-w-xs flex-col rounded-xl p-5 sm:max-w-xs">
          <DialogHeader>
            <IconBrandAndroid
              aria-hidden
              className="mx-auto size-8 text-ink sm:mx-0"
              strokeWidth={1.5}
            />
            <DialogTitle className="font-normal">
              Add to Home Screen
            </DialogTitle>
            <DialogDescription>
              {onInstall
                ? "Install the app to get event updates and notifications."
                : 'Tap \u22EE in the top right, then "Add to Home screen" or "Install app".'}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            {onInstall && (
              <Button
                type="button"
                className="w-full rounded-full"
                onClick={onInstall}
              >
                Install app
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              className="w-full rounded-full"
              onClick={() => onOpenChange(false)}
            >
              {onInstall ? "Not now" : "Done"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    );
  }

  const handleOpenChange = (next: boolean) => {
    if (!next) setStep(0);
    onOpenChange(next);
  };

  const isLast = step === IOS_STEPS.length - 1;
  const current = IOS_STEPS[step];

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-xs gap-3 rounded-xl p-4 sm:max-w-xs">
        <DialogHeader>
          <IconBrandApple
            aria-hidden
            className="mx-auto size-8 text-ink sm:mx-0"
            strokeWidth={1.5}
          />
          <DialogTitle className="font-normal">Add to Home Screen</DialogTitle>
          <DialogDescription className="min-h-10">
            {current.caption}
          </DialogDescription>
        </DialogHeader>

        <div className="flex h-[min(38vh,20rem)] items-center justify-center overflow-hidden rounded-xl border border-ink/10">
          <img
            src={current.src}
            alt={current.caption}
            className="max-h-full max-w-full object-contain"
          />
        </div>

        <div className="flex items-center justify-center gap-1.5">
          {IOS_STEPS.map((s, i) => (
            <span
              key={s.src}
              className={cn(
                "size-1.5 rounded-full transition-colors",
                i === step ? "bg-tide" : "bg-ink/25",
              )}
            />
          ))}
        </div>

        <div className="flex items-center justify-between gap-2">
          <Button
            type="button"
            variant="outline"
            className="rounded-full"
            disabled={step === 0}
            onClick={() => setStep((s) => Math.max(0, s - 1))}
          >
            Back
          </Button>
          <Button
            type="button"
            className="rounded-full"
            onClick={() => {
              if (isLast) {
                handleOpenChange(false);
              } else {
                setStep((s) => Math.min(IOS_STEPS.length - 1, s + 1));
              }
            }}
          >
            {isLast ? "Done" : "Next"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
