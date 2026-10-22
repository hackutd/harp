import {
  IconAlertTriangle,
  IconMail,
  IconSpeakerphone,
} from "@tabler/icons-react";
import { useEffect, useState } from "react";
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
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  fetchDecisionEmailStats,
  sendDecisionEmails,
} from "@/pages/superadmin/reviews/api";
import type {
  DecidedStatus,
  DecisionEmailMode,
  DecisionEmailStats,
} from "@/pages/superadmin/reviews/types";
import {
  APPLICATION_STATUS_LABELS,
  DECIDED_STATUSES,
} from "@/pages/superadmin/reviews/types";
import { errorAlert } from "@/shared/lib/api";

const STATUS_DESCRIPTIONS: Record<DecidedStatus, string> = {
  accepted: "Congratulations email with a link to the portal.",
  waitlisted: "Explains the waitlist and that spots may still open up.",
  rejected: "Warm decline that encourages reapplying next year.",
};

interface SendDecisionsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The tab it opens on: the per-status emails or the announcement. */
  initialMode: DecisionEmailMode;
}

export function SendDecisionsDialog({
  open,
  onOpenChange,
  initialMode,
}: SendDecisionsDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[92vh] w-full flex-col gap-0 p-0 sm:max-w-3xl">
        {/* Remount on each open so counts and selections start fresh */}
        {open && (
          <SendDecisionsDialogBody
            onOpenChange={onOpenChange}
            initialMode={initialMode}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function SendDecisionsDialogBody({
  onOpenChange,
  initialMode,
}: Omit<SendDecisionsDialogProps, "open">) {
  const [mode, setMode] = useState<DecisionEmailMode>(initialMode);
  const [selected, setSelected] = useState<DecidedStatus[]>([]);
  const [resendAll, setResendAll] = useState(false);
  const [sendPush, setSendPush] = useState(true);

  const [emailStats, setEmailStats] = useState<DecisionEmailStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  useEffect(() => {
    const controller = new AbortController();

    fetchDecisionEmailStats(controller.signal).then((res) => {
      if (controller.signal.aborted) return;
      if (res.status === 200 && res.data) {
        setEmailStats(res.data.stats);
      } else {
        errorAlert(res);
      }
      setStatsLoading(false);
    });

    return () => controller.abort();
  }, []);

  async function refreshStats() {
    setStatsLoading(true);
    const res = await fetchDecisionEmailStats();
    if (res.status === 200 && res.data) {
      setEmailStats(res.data.stats);
    } else {
      errorAlert(res);
    }
    setStatsLoading(false);
  }

  const countsFor = (status: DecidedStatus) => emailStats?.[status];

  // In decision mode the audience is what's ticked; the announcement always
  // goes to every decided applicant, so its count comes from the server.
  const recipientCount =
    mode === "announcement"
      ? resendAll
        ? (emailStats?.announcement.total ?? 0)
        : (emailStats?.announcement.pending ?? 0)
      : selected.reduce((sum, status) => {
          const counts = countsFor(status);
          if (!counts) return sum;
          return sum + (resendAll ? counts.total : counts.pending);
        }, 0);

  const canSend =
    !statsLoading &&
    recipientCount > 0 &&
    (mode === "announcement" || selected.length > 0);

  function toggleStatus(status: DecidedStatus, checked: boolean) {
    setSelected((prev) =>
      checked ? [...prev, status] : prev.filter((s) => s !== status),
    );
  }

  async function handleSend() {
    setConfirmOpen(false);
    setSending(true);

    const res = await sendDecisionEmails({
      mode,
      statuses: mode === "decision" ? selected : undefined,
      resend_all: resendAll,
      send_push: sendPush,
    });

    if (res.status === 200 && res.data) {
      const { queued, skipped, push_recipients: pushed } = res.data;
      if (queued === 0) {
        toast.info(
          skipped > 0
            ? `Nothing to send — all ${skipped} applicant(s) were already emailed`
            : "Nothing to send — no applicants matched",
        );
      } else {
        toast.success(
          `Sending ${queued} email(s)${pushed > 0 ? ` and ${pushed} push alert(s)` : ""}${skipped > 0 ? `, skipped ${skipped} already emailed` : ""}`,
        );
      }
      await refreshStats();
      onOpenChange(false);
    } else {
      errorAlert(res);
    }

    setSending(false);
  }

  return (
    <>
      <DialogHeader className="shrink-0 border-b px-6 py-4">
        <DialogTitle className="flex items-center gap-2">
          <IconMail className="size-4" />
          Send decisions
        </DialogTitle>
        <DialogDescription>
          Email applicants their decision, or announce that decisions are out
          without revealing them. Each uses its template from this page.
        </DialogDescription>
      </DialogHeader>

      <div className="flex-1 overflow-y-auto px-6 py-4">
        <Tabs
          value={mode}
          onValueChange={(value) => setMode(value as DecisionEmailMode)}
        >
          <TabsList className="w-full">
            <TabsTrigger value="decision" className="cursor-pointer">
              <IconMail className="size-3.5" />
              Decision emails
            </TabsTrigger>
            <TabsTrigger value="announcement" className="cursor-pointer">
              <IconSpeakerphone className="size-3.5" />
              Decisions are out
            </TabsTrigger>
          </TabsList>

          <TabsContent value="decision" className="mt-4 space-y-3">
            <p className="text-sm text-muted-foreground">
              Each group gets its own email telling them their result. Pick who
              to send to.
            </p>

            {statsLoading ? (
              <div className="space-y-2">
                {DECIDED_STATUSES.map((status) => (
                  <Skeleton key={status} className="h-16 w-full rounded-md" />
                ))}
              </div>
            ) : (
              DECIDED_STATUSES.map((status) => {
                const counts = countsFor(status);
                const pending = counts?.pending ?? 0;
                const sent = counts?.sent ?? 0;
                const availableCount = resendAll
                  ? (counts?.total ?? 0)
                  : pending;

                return (
                  <div
                    key={status}
                    className="flex items-start gap-3 rounded-md border p-3"
                  >
                    <Checkbox
                      id={`send-${status}`}
                      checked={selected.includes(status)}
                      onCheckedChange={(checked) =>
                        toggleStatus(status, !!checked)
                      }
                      disabled={availableCount === 0}
                      className="mt-0.5 cursor-pointer"
                    />
                    <div className="grid flex-1 gap-1">
                      <div className="flex items-center justify-between">
                        <Label
                          htmlFor={`send-${status}`}
                          className="cursor-pointer text-sm font-medium"
                        >
                          {APPLICATION_STATUS_LABELS[status]}
                        </Label>
                        <Badge
                          variant="secondary"
                          className="text-xs font-light"
                        >
                          {availableCount} to email
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {STATUS_DESCRIPTIONS[status]}
                      </p>
                      {sent > 0 && (
                        <p className="text-xs text-muted-foreground">
                          {sent} already emailed
                          {resendAll ? " (will be re-sent)" : " — skipped"}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </TabsContent>

          <TabsContent value="announcement" className="mt-4 space-y-3">
            <div className="rounded-md border p-4">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium">All decided applicants</p>
                {statsLoading ? (
                  <Skeleton className="h-5 w-20 rounded-full" />
                ) : (
                  <Badge variant="secondary" className="text-xs font-light">
                    {recipientCount} to email
                  </Badge>
                )}
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Goes to everyone whose decision has been released. The email
                says decisions are out and links to the portal — it does not
                reveal the outcome. Applicants without a released decision are
                excluded, since they have nothing to look up yet.
              </p>
              {!statsLoading && (emailStats?.announcement.sent ?? 0) > 0 && (
                <p className="mt-2 text-xs text-muted-foreground">
                  {emailStats?.announcement.sent} already emailed
                  {resendAll ? " (will be re-sent)" : " — skipped"}
                </p>
              )}
            </div>
          </TabsContent>
        </Tabs>

        <div className="mt-4 flex items-start justify-between gap-4 rounded-md border p-3">
          <div className="grid gap-1">
            <Label
              htmlFor="resend-all"
              className="cursor-pointer text-sm font-medium"
            >
              Resend to applicants already emailed
            </Label>
            <p className="text-xs text-muted-foreground">
              Off by default. Turn this on only if a previous send failed or the
              wording changed — it emails people a second time.
            </p>
          </div>
          <Switch
            id="resend-all"
            checked={resendAll}
            onCheckedChange={setResendAll}
            className="mt-0.5 cursor-pointer"
          />
        </div>

        <div className="mt-2 flex items-start justify-between gap-4 rounded-md border p-3">
          <div className="grid gap-1">
            <Label
              htmlFor="send-push"
              className="cursor-pointer text-sm font-medium"
            >
              Also send a push notification
            </Label>
            <p className="text-xs text-muted-foreground">
              Applicants who turned on notifications in the portal get a
              &quot;Decisions are out&quot; alert on their phone or browser
              after the email. It never includes the decision itself.
            </p>
          </div>
          <Switch
            id="send-push"
            checked={sendPush}
            onCheckedChange={setSendPush}
            className="mt-0.5 cursor-pointer"
          />
        </div>

        <p className="mt-2 text-xs text-muted-foreground">
          Only released decisions are emailed, so an email never shows something
          the portal does not. Counts here cover released decisions only.
        </p>

        {resendAll && (
          <div className="mt-2 flex items-start gap-1.5 rounded-md bg-yellow-50 p-2 text-yellow-800">
            <IconAlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            <p className="text-xs">
              Duplicate protection is off — everyone selected will be emailed,
              including those who already received this email.
            </p>
          </div>
        )}
      </div>

      <DialogFooter className="shrink-0 border-t px-6 py-4 sm:justify-end">
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="cursor-pointer font-light"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            size="sm"
            className="cursor-pointer"
            disabled={!canSend}
            loading={sending}
            onClick={() => setConfirmOpen(true)}
          >
            {sending
              ? "Sending..."
              : `Send to ${recipientCount} applicant${recipientCount === 1 ? "" : "s"}`}
          </Button>
        </div>
      </DialogFooter>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Email {recipientCount} applicant
              {recipientCount === 1 ? "" : "s"}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {mode === "announcement"
                ? "This tells every decided applicant that decisions are out, without saying what their decision is."
                : `This tells ${selected.map((s) => APPLICATION_STATUS_LABELS[s].toLowerCase()).join(", ")} applicants their result.`}{" "}
              Emails cannot be unsent.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="cursor-pointer">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction onClick={handleSend} className="cursor-pointer">
              Yes, send emails
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
