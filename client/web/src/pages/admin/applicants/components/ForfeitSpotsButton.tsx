import { IconUserMinus } from "@tabler/icons-react";
import { useState } from "react";
import { toast } from "sonner";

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

import { forfeitRSVPs } from "../api";

interface ForfeitSpotsButtonProps {
  applicationIds: string[];
  onForfeited: () => void;
}

function spots(count: number): string {
  return `${count} spot${count === 1 ? "" : "s"}`;
}

/** Gives up the RSVP spots of the ticked hackers who never RSVP'd. */
export function ForfeitSpotsButton({
  applicationIds,
  onForfeited,
}: ForfeitSpotsButtonProps) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const count = applicationIds.length;

  const handleConfirm = async (e: React.MouseEvent) => {
    // Stay open until the request settles, so a failure can be retried.
    e.preventDefault();
    setSaving(true);
    const res = await forfeitRSVPs(applicationIds);
    setSaving(false);

    if (res.status !== 200 || !res.data) {
      toast.error(res.error ?? "Failed to give up spots");
      return;
    }
    const { forfeited, skipped } = res.data;
    toast.success(
      skipped > 0
        ? `Gave up ${spots(forfeited)}. ${skipped} skipped: they RSVP'd first or aren't released.`
        : `Gave up ${spots(forfeited)}`,
    );
    setOpen(false);
    onForfeited();
  };

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button
          size="sm"
          variant="destructive"
          className="cursor-pointer font-light"
          disabled={count === 0}
        >
          <IconUserMinus className="size-3.5" />
          Give up {spots(count)}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Give up {spots(count)}?</AlertDialogTitle>
          <AlertDialogDescription>
            These hackers haven&apos;t RSVP&apos;d. They will no longer be able
            to RSVP or check in, and their dashboard will say their RSVP
            expired. Their application is kept: Reset RSVP on their review
            reopens a spot.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="cursor-pointer" disabled={saving}>
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction
            className="cursor-pointer"
            disabled={saving}
            onClick={handleConfirm}
          >
            Give up {spots(count)}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
