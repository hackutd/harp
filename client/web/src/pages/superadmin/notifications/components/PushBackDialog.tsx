import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const DEFAULT_MINUTES = 15;
const MAX_MINUTES = 1440;

interface PushBackFormProps {
  count: number;
  saving: boolean;
  onSubmit: (minutes: number) => Promise<boolean>;
  onCancel: () => void;
}

function PushBackForm({
  count,
  saving,
  onSubmit,
  onCancel,
}: PushBackFormProps) {
  const [minutes, setMinutes] = useState(String(DEFAULT_MINUTES));
  const value = Number(minutes);
  const valid = Number.isInteger(value) && value >= 1 && value <= MAX_MINUTES;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid || saving) return;
    if (await onSubmit(value)) onCancel();
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="push-back-minutes">Minutes</Label>
        <Input
          id="push-back-minutes"
          type="number"
          min={1}
          max={MAX_MINUTES}
          step={1}
          value={minutes}
          onChange={(e) => setMinutes(e.target.value)}
          aria-invalid={!valid}
          autoFocus
          required
        />
        {!valid && (
          <p role="alert" className="text-sm text-destructive">
            Enter a whole number between 1 and {MAX_MINUTES}.
          </p>
        )}
      </div>
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          onClick={onCancel}
          disabled={saving}
          className="cursor-pointer"
        >
          Cancel
        </Button>
        <Button
          type="submit"
          disabled={!valid || saving}
          loading={saving}
          className="cursor-pointer"
        >
          Push back {count} notification{count === 1 ? "" : "s"}
        </Button>
      </DialogFooter>
    </form>
  );
}

interface PushBackDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  count: number;
  saving: boolean;
  onSubmit: (minutes: number) => Promise<boolean>;
}

export function PushBackDialog({
  open,
  onOpenChange,
  count,
  saving,
  onSubmit,
}: PushBackDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Push back notifications</DialogTitle>
          <DialogDescription>
            Moves each selected notification later by the same number of
            minutes. Running &ldquo;From schedule&rdquo; again rebuilds schedule
            reminders from event times, so move late events on the schedule too.
          </DialogDescription>
        </DialogHeader>
        {open && (
          <PushBackForm
            count={count}
            saving={saving}
            onSubmit={onSubmit}
            onCancel={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
