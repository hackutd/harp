import { IconAlertTriangle, IconUserCheck } from "@tabler/icons-react";
import { useState } from "react";
import { toast } from "sonner";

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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { admitHacker } from "../api";

const INPUT_CLASS =
  "bg-zinc-950 border-zinc-800 text-zinc-100 placeholder:text-zinc-600 focus-visible:ring-red-400/20 focus-visible:border-red-400";

export function AdmitHackerDialog() {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [email, setEmail] = useState("");
  const [confirmText, setConfirmText] = useState("");

  const target = email.trim();
  const confirmed =
    target.includes("@") &&
    confirmText.trim().toLowerCase() === target.toLowerCase();

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) {
      setEmail("");
      setConfirmText("");
    }
  };

  const handleAdmit = async () => {
    if (!confirmed) return;
    setLoading(true);
    try {
      const res = await admitHacker(target);
      if (res.error || !res.data) {
        toast.error(res.error ?? "Couldn't admit them");
        return;
      }
      const group = res.data.meal_group
        ? ` Meal group ${res.data.meal_group}.`
        : "";
      toast.success(
        res.data.already_checked_in
          ? `${res.data.email} was already checked in, and is now accepted and RSVP-confirmed.${group}`
          : `${res.data.email} is accepted, RSVP-confirmed and checked in.${group}`,
      );
      handleOpenChange(false);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button className="w-full sm:w-auto cursor-pointer bg-white text-black hover:bg-zinc-200">
          <IconUserCheck className="mr-2 size-4" />
          Admit hacker
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg bg-zinc-900 border-zinc-800 text-zinc-100">
        <DialogHeader>
          <DialogTitle className="text-red-400 flex items-center gap-2">
            <IconAlertTriangle className="size-5" />
            Admit hacker
          </DialogTitle>
          <DialogDescription className="text-zinc-400">
            Lets someone in past every gate. Their application becomes accepted
            and released, their RSVP confirmed and they're checked in, whatever
            their status was, so they can use the directory, teams, hardware, 3D
            prints and codes. No email is sent. They need to have signed in to
            HARP once.
          </DialogDescription>
        </DialogHeader>

        <div className="py-2 space-y-4">
          <div className="space-y-2">
            <Label htmlFor="admit-email" className="text-zinc-100">
              Email
            </Label>
            <Input
              id="admit-email"
              type="email"
              autoComplete="off"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="hacker@example.com"
              className={INPUT_CLASS}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="admit-confirm" className="text-zinc-100">
              Type the email again to confirm
            </Label>
            <Input
              id="admit-confirm"
              autoComplete="off"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              onPaste={(e) => e.preventDefault()}
              placeholder={target || "hacker@example.com"}
              className={INPUT_CLASS}
            />
          </div>
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => handleOpenChange(false)}
            disabled={loading}
            className="bg-transparent border-zinc-700 text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100"
          >
            Cancel
          </Button>
          <Button
            variant="destructive"
            onClick={handleAdmit}
            loading={loading}
            disabled={!confirmed}
          >
            Admit
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
