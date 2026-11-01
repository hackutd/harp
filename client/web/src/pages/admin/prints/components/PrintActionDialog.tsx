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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { PrintJob } from "@/shared/lib/prints";

import { usePrintsStore } from "../store";
import type { PrintAction } from "../types";

/** The actions that need more than a click: a message, or a printer. */
export type DialogAction = Extract<
  PrintAction,
  "changes" | "reject" | "retry" | "start"
>;

const COPY: Record<
  DialogAction,
  { title: string; description: string; confirm: string }
> = {
  changes: {
    title: "Ask for changes",
    description:
      "The team gets your message by email and uploads a fixed file. It keeps its place in line.",
    confirm: "Send back",
  },
  reject: {
    title: "Turn down this print",
    description: "The team is told by email. Say why if you can.",
    confirm: "Turn down",
  },
  retry: {
    title: "Retry this print",
    description:
      "It comes off the printer and goes back in the queue ahead of newer prints. The team gets a heads-up.",
    confirm: "Back to the queue",
  },
  start: {
    title: "Start printing",
    description:
      "Pick the printer it's on and the slicer's estimate. The team sees when it should be done.",
    confirm: "Start",
  },
};

interface PrintActionDialogProps {
  action: DialogAction | null;
  job: PrintJob | null;
  onClose: () => void;
}

export function PrintActionDialog({
  action,
  job,
  onClose,
}: PrintActionDialogProps) {
  const printers = usePrintsStore((s) => s.printers);
  const printing = usePrintsStore((s) => s.printing);
  const saving = usePrintsStore((s) => s.saving);
  const act = usePrintsStore((s) => s.act);
  const busy = new Set(printing.map((j) => j.printer_id));
  const idle = printers.filter((p) => !p.offline && !busy.has(p.id));
  // Mounted afresh for each job and action (the parent keys it), so every
  // opening starts clean, on the first free printer.
  const [message, setMessage] = useState("");
  const [printerId, setPrinterId] = useState(() => idle[0]?.id ?? "");
  const [hours, setHours] = useState("1");
  const [minutes, setMinutes] = useState("0");
  const estimate = Number(hours) * 60 + Number(minutes);

  if (!action || !job) return null;
  const copy = COPY[action];
  const canSubmit =
    action === "start"
      ? !!printerId && Number.isInteger(estimate) && estimate > 0
      : action !== "changes" || message.trim() !== "";

  const submit = async () => {
    const result = await act(
      job.id,
      action,
      action === "start"
        ? { printer_id: printerId, est_minutes: estimate }
        : { message },
    );
    if (result !== "failed") onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{copy.title}</DialogTitle>
          <DialogDescription>
            {job.file_name}. {copy.description}
          </DialogDescription>
        </DialogHeader>

        {action === "start" ? (
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="print-printer">Printer</Label>
              {idle.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Every printer is busy or offline.
                </p>
              ) : (
                <Select value={printerId} onValueChange={setPrinterId}>
                  <SelectTrigger id="print-printer" className="w-full">
                    <SelectValue placeholder="Pick a printer" />
                  </SelectTrigger>
                  <SelectContent
                    position="popper"
                    align="start"
                    matchTriggerHeight={false}
                  >
                    {idle.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="print-hours">Slicer estimate</Label>
              <div className="flex items-center gap-2">
                <Input
                  id="print-hours"
                  type="number"
                  min={0}
                  max={47}
                  value={hours}
                  onChange={(e) => setHours(e.target.value)}
                  className="w-20"
                  aria-label="Hours"
                />
                <span className="text-sm text-muted-foreground">h</span>
                <Input
                  type="number"
                  min={0}
                  max={59}
                  step={5}
                  value={minutes}
                  onChange={(e) => setMinutes(e.target.value)}
                  className="w-20"
                  aria-label="Minutes"
                />
                <span className="text-sm text-muted-foreground">m</span>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <Label htmlFor="print-message">
              {action === "changes"
                ? "What needs to change?"
                : "Note to the team (optional)"}
            </Label>
            <Textarea
              id="print-message"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              maxLength={1000}
              rows={4}
              placeholder={
                action === "changes"
                  ? "It's 400 mm wide; our beds are 256 mm. Scale it down or split it into two parts."
                  : undefined
              }
            />
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={saving}
            disabled={!canSubmit}
            variant={action === "reject" ? "destructive" : "default"}
            onClick={() => void submit()}
          >
            {copy.confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
