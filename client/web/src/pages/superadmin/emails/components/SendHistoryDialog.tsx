import { IconRefresh } from "@tabler/icons-react";
import { useEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { errorAlert } from "@/shared/lib/api";

import { fetchEmailSendFailures, fetchEmailSends } from "../api";
import type { EmailSend, EmailSendFailure } from "../types";
import { describeAudience } from "../utils";

interface SendHistoryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function SendHistoryDialog({
  open,
  onOpenChange,
}: SendHistoryDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Send history</DialogTitle>
          <DialogDescription>
            The latest sends from this page. Decision emails are tracked on each
            application instead.
          </DialogDescription>
        </DialogHeader>
        {open && <SendHistoryList />}
      </DialogContent>
    </Dialog>
  );
}

function SendHistoryList() {
  const [sends, setSends] = useState<EmailSend[] | null>(null);
  // Bumped by Refresh to fetch again.
  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetchEmailSends(controller.signal).then((res) => {
      if (controller.signal.aborted) return;
      if (res.status === 200 && res.data) {
        setSends(res.data.sends);
      } else {
        errorAlert(res);
        setSends([]);
      }
    });
    return () => controller.abort();
  }, [reloads]);

  if (sends === null) return <Skeleton className="h-48 w-full" />;
  if (sends.length === 0) {
    return <p className="text-sm text-muted-foreground">Nothing sent yet.</p>;
  }

  return (
    <div className="space-y-2">
      <div className="flex justify-end">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setReloads((n) => n + 1)}
        >
          <IconRefresh className="size-4" />
          Refresh
        </Button>
      </div>
      <ul className="flex max-h-[60svh] flex-col divide-y overflow-y-auto">
        {sends.map((send) => (
          <SendRow key={send.id} send={send} />
        ))}
      </ul>
    </div>
  );
}

function SendRow({ send }: { send: EmailSend }) {
  const [failures, setFailures] = useState<EmailSendFailure[] | null>(null);
  const [showFailures, setShowFailures] = useState(false);
  const pending = send.total - send.sent - send.failed;

  const toggleFailures = async () => {
    setShowFailures((v) => !v);
    if (failures) return;
    const res = await fetchEmailSendFailures(send.id);
    if (res.status === 200 && res.data) setFailures(res.data.failures);
    else errorAlert(res);
  };

  return (
    <li className="space-y-1 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium">{send.template_name}</p>
        <div className="flex gap-1.5">
          <Badge variant="secondary">{send.sent} sent</Badge>
          {send.failed > 0 && (
            <Button
              variant="outline"
              size="sm"
              className="h-5.5 px-2 text-xs text-destructive"
              onClick={toggleFailures}
            >
              {send.failed} failed
            </Button>
          )}
          {pending > 0 && (
            <Badge variant="outline">
              {send.finished_at ? `${pending} not sent` : `${pending} sending`}
            </Badge>
          )}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        {new Date(send.created_at).toLocaleString()}
        {send.sent_by_email && ` · ${send.sent_by_email}`} ·{" "}
        {describeAudience(send.audience)}
      </p>
      {showFailures && (
        <ul className="mt-1 space-y-0.5 rounded-md bg-muted p-2 text-xs">
          {failures === null ? (
            <li>Loading…</li>
          ) : (
            failures.map((f) => (
              <li key={f.email} className="break-words">
                <span className="font-medium">{f.email}</span>: {f.error}
              </li>
            ))
          )}
        </ul>
      )}
    </li>
  );
}
