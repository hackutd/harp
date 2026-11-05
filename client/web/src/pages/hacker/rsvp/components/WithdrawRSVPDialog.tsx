import { useState } from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { errorAlert } from "@/shared/lib/api";

import { withdrawMyRSVP } from "../api";
import type { RSVPInfo } from "../types";

const CONFIRM_PHRASE = "withdraw";

interface WithdrawRSVPDialogProps {
  onWithdrawn: (rsvp: RSVPInfo) => void;
}

/** Gives back a confirmed spot once the hacker types the confirm phrase. */
export function WithdrawRSVPDialog({ onWithdrawn }: WithdrawRSVPDialogProps) {
  const [open, setOpen] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [withdrawing, setWithdrawing] = useState(false);
  // Phone keyboards capitalise the first letter, so case doesn't matter.
  const confirmed = confirmText.trim().toLowerCase() === CONFIRM_PHRASE;

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) setConfirmText("");
  };

  const handleWithdraw = async (e: React.MouseEvent) => {
    // Stay open until the request settles, so a failure can be retried.
    e.preventDefault();
    if (!confirmed) return;
    setWithdrawing(true);
    const res = await withdrawMyRSVP();
    setWithdrawing(false);
    if (res.status === 200 && res.data) {
      handleOpenChange(false);
      onWithdrawn(res.data);
    } else {
      errorAlert(res);
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          className="h-12 w-full rounded-full text-sm font-light text-ink/65 hover:text-ink"
        >
          I can&apos;t make it anymore, withdraw my RSVP
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent className="rounded-xl border-ink/10">
        <AlertDialogHeader>
          <AlertDialogTitle className="font-light tracking-tight text-ink">
            Withdraw your RSVP?
          </AlertDialogTitle>
          <AlertDialogDescription className="font-light text-ink/65">
            You&apos;ll no longer be able to attend the event. Your QR code
            won&apos;t check you in at the door, and you can&apos;t RSVP again.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="space-y-2">
          <Label htmlFor="withdraw-confirm" className="font-light text-ink/65">
            Type <span className="font-medium text-ink">{CONFIRM_PHRASE}</span>{" "}
            to confirm
          </Label>
          <Input
            id="withdraw-confirm"
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            disabled={withdrawing}
          />
        </div>
        <AlertDialogFooter className="gap-3">
          <AlertDialogCancel
            disabled={withdrawing}
            className="h-11 rounded-full border-ink/10 px-6 font-normal hover:bg-ink/5"
          >
            Keep my spot
          </AlertDialogCancel>
          <AlertDialogAction
            disabled={!confirmed || withdrawing}
            onClick={handleWithdraw}
            className="h-11 rounded-full bg-destructive px-6 font-normal text-ink hover:bg-destructive-hover"
          >
            Withdraw
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
