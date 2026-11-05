import { IconAlertTriangle, IconDownload, IconSend } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Alert, AlertDescription } from "@/components/ui/alert";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { downloadFile, errorAlert } from "@/shared/lib/api";
import { fetchScanTypes } from "@/shared/scans/api";
import type { ScanType } from "@/shared/scans/types";
import type { RSVPStatus } from "@/types";

import { audienceExportUrl, sendEmail } from "../api";
import { useAudiencePreview } from "../hooks/useAudiencePreview";
import type { AudienceMode } from "../types";
import {
  AUDIENCE_ROLES,
  type AudienceForm,
  audienceFromForm,
  EMPTY_AUDIENCE_FORM,
  parseEmailList,
  roleLabel,
  type TriState,
  VISIBLE_STATUSES,
  visibleStatusLabel,
} from "../utils";

// Only the event RSVP can be forfeited or withdrawn; the travel form can't.
const TRAVEL_RSVP_STATUSES: RSVPStatus[] = ["pending", "confirmed", "declined"];
const RSVP_STATUSES: RSVPStatus[] = [
  ...TRAVEL_RSVP_STATUSES,
  "forfeited",
  "withdrawn",
];
const RSVP_LABELS: Record<RSVPStatus, string> = {
  pending: "Pending",
  confirmed: "Confirmed",
  declined: "Declined",
  forfeited: "Expired",
  withdrawn: "Withdrawn",
};

interface SendEmailDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  templateKey: string;
  templateName: string;
  /** Unsaved edits are never sent, so the dialog asks for a save first. */
  hasUnsavedEdits: boolean;
}

export function SendEmailDialog({
  open,
  onOpenChange,
  ...props
}: SendEmailDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[92vh] w-full flex-col gap-0 p-0 sm:max-w-3xl">
        {/* Remount on each open so the audience starts fresh */}
        {open && <SendEmailDialogBody onOpenChange={onOpenChange} {...props} />}
      </DialogContent>
    </Dialog>
  );
}

function SendEmailDialogBody({
  onOpenChange,
  templateKey,
  templateName,
  hasUnsavedEdits,
}: Omit<SendEmailDialogProps, "open">) {
  const [form, setForm] = useState<AudienceForm>(EMPTY_AUDIENCE_FORM);
  const [skipAlreadySent, setSkipAlreadySent] = useState(true);
  const [sendPush, setSendPush] = useState(false);
  const [scanTypes, setScanTypes] = useState<ScanType[]>([]);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [exporting, setExporting] = useState(false);

  const audience = audienceFromForm(form);
  const { summary, error } = useAudiencePreview(templateKey, audience);
  const recipientCount = summary
    ? summary.total - (skipAlreadySent ? summary.already_sent : 0)
    : 0;
  // The server refuses these: a QR code needs an account to encode.
  const qrWithoutAccounts =
    templateKey === "qr_email" && (summary?.without_account ?? 0) > 0;
  const update = (patch: Partial<AudienceForm>) =>
    setForm((f) => ({ ...f, ...patch }));

  useEffect(() => {
    const controller = new AbortController();
    fetchScanTypes(controller.signal).then((res) => {
      if (!controller.signal.aborted && res.data) {
        setScanTypes(res.data.scan_types);
      }
    });
    return () => controller.abort();
  }, []);

  async function handleSend() {
    if (!audience) return;
    setConfirmOpen(false);
    setSending(true);
    const res = await sendEmail({
      template_key: templateKey,
      audience,
      skip_already_sent: skipAlreadySent,
      send_push: sendPush,
    });
    setSending(false);

    if (res.status === 202 && res.data) {
      const { queued, skipped, push_recipients: pushed } = res.data;
      toast.success(
        `Sending ${queued} email${queued === 1 ? "" : "s"}${pushed > 0 ? ` and ${pushed} push alert${pushed === 1 ? "" : "s"}` : ""}${skipped > 0 ? `, skipped ${skipped} already sent` : ""}. Progress is in Send history.`,
      );
      onOpenChange(false);
    } else {
      errorAlert(res);
    }
  }

  async function handleExport() {
    if (!audience) return;
    setExporting(true);
    const res = await downloadFile(audienceExportUrl(audience), "emails.csv");
    setExporting(false);
    if (res.status !== 200) errorAlert(res);
  }

  return (
    <>
      <DialogHeader className="shrink-0 border-b px-6 py-4">
        <DialogTitle>Send {templateName}</DialogTitle>
        <DialogDescription>
          Pick who gets the saved version of this email.
        </DialogDescription>
      </DialogHeader>

      <div className="flex-1 space-y-4 overflow-y-auto px-6 py-4">
        {hasUnsavedEdits && (
          <Alert>
            <IconAlertTriangle />
            <AlertDescription>
              You have unsaved edits. Save them first: only the saved version is
              sent.
            </AlertDescription>
          </Alert>
        )}

        <Tabs
          value={form.mode}
          onValueChange={(mode) => update({ mode: mode as AudienceMode })}
        >
          <TabsList className="w-full">
            <TabsTrigger value="filter">Filter</TabsTrigger>
            <TabsTrigger value="list">Pasted list</TabsTrigger>
          </TabsList>

          <TabsContent value="filter" className="mt-4 space-y-4">
            <p className="text-sm text-muted-foreground">
              Everyone matching every filter you set. Leave a group empty to not
              filter on it; with nothing set, it goes to every user.
            </p>
            <CheckboxGroup
              legend="Role"
              options={AUDIENCE_ROLES}
              label={roleLabel}
              value={form.roles}
              onChange={(roles) => update({ roles })}
            />
            <CheckboxGroup
              legend="Application status"
              hint="What the hacker sees: under review until a decision is released."
              options={VISIBLE_STATUSES}
              label={visibleStatusLabel}
              value={form.statuses}
              onChange={(statuses) => update({ statuses })}
            />
            <CheckboxGroup
              legend="RSVP"
              options={RSVP_STATUSES}
              label={(s) => RSVP_LABELS[s]}
              value={form.rsvp}
              onChange={(rsvp) => update({ rsvp })}
            />
            <CheckboxGroup
              legend="Travel RSVP"
              options={TRAVEL_RSVP_STATUSES}
              label={(s) => RSVP_LABELS[s]}
              value={form.travel_rsvp}
              onChange={(travel_rsvp) => update({ travel_rsvp })}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <TriStateSelect
                id="audience-checked-in"
                label="Checked in"
                yes="Checked in"
                no="Not checked in"
                value={form.checked_in}
                onChange={(checked_in) => update({ checked_in })}
              />
              <TriStateSelect
                id="audience-walk-in"
                label="Walk-ins"
                yes="Walk-ins only"
                no="No walk-ins"
                value={form.walk_in}
                onChange={(walk_in) => update({ walk_in })}
              />
            </div>
            {scanTypes.length > 0 && (
              <CheckboxGroup
                legend="Scanned for"
                hint="Anyone scanned for at least one of these."
                options={scanTypes.map((t) => t.name)}
                label={(name) =>
                  scanTypes.find((t) => t.name === name)?.display_name ?? name
                }
                value={form.scan_types}
                onChange={(scan_types) => update({ scan_types })}
              />
            )}
          </TabsContent>

          <TabsContent value="list" className="mt-4 space-y-2">
            <Label htmlFor="audience-emails">Email addresses</Label>
            <Textarea
              id="audience-emails"
              rows={8}
              value={form.emailsText}
              placeholder="ada@example.com, grace@example.com"
              onChange={(e) => update({ emailsText: e.target.value })}
              className="font-mono text-xs"
            />
            <p className="text-xs text-muted-foreground">
              Separate with commas, spaces or new lines.{" "}
              {parseEmailList(form.emailsText).length} address
              {parseEmailList(form.emailsText).length === 1 ? "" : "es"}.
              Addresses without an account get the email with no name filled in.
            </p>
          </TabsContent>
        </Tabs>

        <AudienceSummary
          hasAudience={audience !== null}
          summary={summary}
          error={error}
        />

        {qrWithoutAccounts && (
          <Alert variant="destructive">
            <IconAlertTriangle />
            <AlertDescription>
              QR codes can only go to people with an account. Remove the
              addresses without one.
            </AlertDescription>
          </Alert>
        )}

        <ToggleRow
          id="skip-already-sent"
          label="Skip people already sent this email"
          hint="Leaves out anyone an earlier send of this email reached."
          checked={skipAlreadySent}
          onChange={setSkipAlreadySent}
        />
        <ToggleRow
          id="send-push"
          label="Also send a push notification"
          hint="Recipients who turned on notifications are told to check their inbox. The alert doesn't include the email."
          checked={sendPush}
          onChange={setSendPush}
        />
      </div>

      <DialogFooter className="shrink-0 border-t px-6 py-4">
        {form.mode === "filter" && (
          <Button
            variant="outline"
            size="sm"
            className="sm:mr-auto"
            disabled={!audience || !summary?.total}
            loading={exporting}
            onClick={handleExport}
          >
            {!exporting && <IconDownload className="size-4" />}
            Export CSV
          </Button>
        )}
        <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
          Cancel
        </Button>
        <Button
          size="sm"
          disabled={
            hasUnsavedEdits || qrWithoutAccounts || recipientCount === 0
          }
          loading={sending}
          onClick={() => setConfirmOpen(true)}
        >
          {!sending && <IconSend className="size-4" />}
          Send to {recipientCount}
        </Button>
      </DialogFooter>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Email {recipientCount}{" "}
              {recipientCount === 1 ? "person" : "people"}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              They get the saved version of {templateName}. Emails can't be
              unsent.
              {/* SendGrid drops these after HARP hands them over. */}
              {templateKey !== "qr_email" &&
                " People who unsubscribed are skipped on delivery but still count as sent in Send history."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleSend}>Send</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function AudienceSummary({
  hasAudience,
  summary,
  error,
}: {
  hasAudience: boolean;
  summary: ReturnType<typeof useAudiencePreview>["summary"];
  error: string | null;
}) {
  if (!hasAudience) {
    return (
      <p className="rounded-md border p-3 text-sm text-muted-foreground">
        Paste at least one address.
      </p>
    );
  }
  if (error) {
    return (
      <Alert variant="destructive">
        <IconAlertTriangle />
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    );
  }
  if (!summary) return <Skeleton className="h-24 w-full" />;

  return (
    <div className="space-y-2 rounded-md border p-3">
      <p className="text-sm">
        <span className="font-medium">
          {summary.total} {summary.total === 1 ? "person" : "people"}
        </span>
        {summary.already_sent > 0 &&
          ` · ${summary.already_sent} already sent this`}
        {summary.without_account > 0 &&
          ` · ${summary.without_account} without an account`}
      </p>
      {summary.sample.length > 0 && (
        <ul className="max-h-40 overflow-y-auto text-xs text-muted-foreground">
          {summary.sample.map((r) => (
            <li key={r.email} className="truncate">
              {r.first_name ? `${r.first_name} · ` : ""}
              {r.email}
              {r.already_sent && " (already sent)"}
            </li>
          ))}
          {summary.total > summary.sample.length && (
            <li>and {summary.total - summary.sample.length} more</li>
          )}
        </ul>
      )}
    </div>
  );
}

interface CheckboxGroupProps<T extends string> {
  legend: string;
  hint?: string;
  options: T[];
  label: (option: T) => string;
  value: T[];
  onChange: (value: T[]) => void;
}

function CheckboxGroup<T extends string>({
  legend,
  hint,
  options,
  label,
  value,
  onChange,
}: CheckboxGroupProps<T>) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">{legend}</legend>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {options.map((option) => {
          const id = `${legend}-${option}`;
          return (
            <div key={option} className="flex items-center gap-2">
              <Checkbox
                id={id}
                checked={value.includes(option)}
                onCheckedChange={(checked) =>
                  onChange(
                    checked
                      ? [...value, option]
                      : value.filter((v) => v !== option),
                  )
                }
              />
              <Label htmlFor={id} className="font-normal">
                {label(option)}
              </Label>
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}

function TriStateSelect({
  id,
  label,
  yes,
  no,
  value,
  onChange,
}: {
  id: string;
  label: string;
  yes: string;
  no: string;
  value: TriState;
  onChange: (value: TriState) => void;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Select value={value} onValueChange={(v) => onChange(v as TriState)}>
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="any">Anyone</SelectItem>
          <SelectItem value="yes">{yes}</SelectItem>
          <SelectItem value="no">{no}</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );
}

function ToggleRow({
  id,
  label,
  hint,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  hint: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-4 rounded-md border p-3">
      <div className="grid gap-1">
        <Label htmlFor={id}>{label}</Label>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}
