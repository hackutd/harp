import { type ReactElement, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

interface ConfirmDialogProps {
  trigger: ReactElement;
  title: string;
  description: string;
  cancelLabel: string;
  confirmLabel: string;
  onConfirm: () => void;
}

/**
 * An "are you sure?" that closes on a click outside it, which an AlertDialog
 * deliberately doesn't.
 */
export function ConfirmDialog({
  trigger,
  title,
  description,
  cancelLabel,
  confirmLabel,
  onConfirm,
}: ConfirmDialogProps) {
  const [open, setOpen] = useState(false);
  return (
    // Styled like the directory's "Withdraw your request?" confirmation.
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent
        showCloseButton={false}
        className="rounded-xl border-ink/10"
      >
        <DialogHeader>
          <DialogTitle className="text-lg font-light tracking-tight text-ink">
            {title}
          </DialogTitle>
          <DialogDescription className="font-light text-ink/65">
            {description}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => setOpen(false)}
            className="h-11 rounded-full border-ink/10 px-6 font-normal hover:bg-ink/5"
          >
            {cancelLabel}
          </Button>
          <Button
            type="button"
            onClick={() => {
              setOpen(false);
              onConfirm();
            }}
            className="h-11 rounded-full bg-destructive px-6 font-normal text-white hover:bg-destructive-hover"
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
