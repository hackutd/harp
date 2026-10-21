import {
  IconDeviceFloppy,
  IconHistory,
  IconMail,
  IconRestore,
  IconSend,
  IconTrash,
} from "@tabler/icons-react";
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
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";

import { useEmailPreview } from "../hooks/useEmailPreview";
import { useEmailsStore } from "../store";
import { isDirty, isSendable } from "../utils";
import { AttachmentsField } from "./AttachmentsField";
import { HtmlEditor } from "./HtmlEditor";
import { PreviewPane } from "./PreviewPane";
import { SendDecisionsDialog } from "./SendDecisionsDialog";
import { SendEmailDialog } from "./SendEmailDialog";
import { VersionsDialog } from "./VersionsDialog";

/** Mount under key={templateKey} so each template starts with a blank preview. */
export function TemplateEditor() {
  const selectedKey = useEmailsStore((s) => s.selectedKey);
  const current = useEmailsStore((s) => s.current);
  const draft = useEmailsStore((s) => s.draft);
  const saving = useEmailsStore((s) => s.saving);
  const sendingTest = useEmailsStore((s) => s.sendingTest);
  const updateDraft = useEmailsStore((s) => s.updateDraft);
  const discardChanges = useEmailsStore((s) => s.discardChanges);
  const resetToDefault = useEmailsStore((s) => s.resetToDefault);
  const loadVersion = useEmailsStore((s) => s.loadVersion);
  const save = useEmailsStore((s) => s.save);
  const sendTest = useEmailsStore((s) => s.sendTest);
  const deleteCampaign = useEmailsStore((s) => s.deleteCampaign);

  const { preview, error } = useEmailPreview(selectedKey, draft);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const [decisionsOpen, setDecisionsOpen] = useState(false);

  if (!selectedKey || !current || !draft) {
    return <Skeleton className="h-[70svh] w-full" />;
  }

  const isCampaign = current.kind === "campaign";
  const dirty = isDirty(draft, current.template);
  const isDefault =
    current.default !== null &&
    !isDirty({ ...draft, name: current.default.name }, current.default);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold">{draft.name || "Untitled"}</h1>
          <p className="text-sm text-muted-foreground">
            {current.description ||
              "A custom email. Send it to anyone with Send."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setHistoryOpen(true)}
          >
            <IconHistory className="size-4" />
            History
          </Button>
          {current.default && (
            <Button
              variant="outline"
              size="sm"
              disabled={isDefault}
              onClick={() => {
                resetToDefault();
                toast.info("Default loaded. Save to use it.");
              }}
            >
              <IconRestore className="size-4" />
              Reset to default
            </Button>
          )}
          {isCampaign && (
            <Button
              variant="outline"
              size="sm"
              disabled={saving}
              onClick={() => setDeleteOpen(true)}
            >
              <IconTrash className="size-4 text-destructive" />
              Delete
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            disabled={sendingTest}
            onClick={sendTest}
          >
            <IconSend className="size-4" />
            {sendingTest ? "Sending…" : "Send test to me"}
          </Button>
          {dirty && (
            <Button variant="ghost" size="sm" onClick={discardChanges}>
              Discard
            </Button>
          )}
          <Button size="sm" disabled={!dirty || saving} onClick={save}>
            <IconDeviceFloppy className="size-4" />
            {saving ? "Saving…" : "Save"}
          </Button>
          {isSendable(current.kind, selectedKey) && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setSendOpen(true)}
            >
              <IconMail className="size-4" />
              Send…
            </Button>
          )}
          {current.kind === "decision" && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setDecisionsOpen(true)}
            >
              <IconMail className="size-4" />
              Send decisions…
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {isCampaign && (
          <Field id="email-name" label="Name">
            <Input
              id="email-name"
              value={draft.name}
              maxLength={100}
              onChange={(e) => updateDraft({ name: e.target.value })}
            />
          </Field>
        )}
        <Field id="email-subject" label="Subject">
          <Input
            id="email-subject"
            value={draft.subject}
            maxLength={300}
            className="font-mono text-xs"
            onChange={(e) => updateDraft({ subject: e.target.value })}
          />
        </Field>
        <Field id="email-from-name" label="From name">
          <Input
            id="email-from-name"
            value={draft.from_name}
            maxLength={100}
            placeholder="Hackathon Settings sender"
            onChange={(e) => updateDraft({ from_name: e.target.value })}
          />
        </Field>
        <Field id="email-reply-to" label="Reply-to">
          <Input
            id="email-reply-to"
            type="email"
            value={draft.reply_to}
            maxLength={254}
            placeholder="Replies go to the sender"
            onChange={(e) => updateDraft({ reply_to: e.target.value })}
          />
        </Field>
        <div className="flex items-center gap-2 self-end pb-2">
          <Switch
            id="email-attach-qr"
            checked={draft.attach_qr}
            onCheckedChange={(checked) => updateDraft({ attach_qr: checked })}
          />
          <Label htmlFor="email-attach-qr">Attach check-in QR code</Label>
        </div>
        <AttachmentsField
          attachments={draft.attachments}
          onChange={(attachments) => updateDraft({ attachments })}
        />
      </div>

      <div className="grid gap-4 lg:h-[calc(100svh-20rem)] lg:min-h-[560px] lg:grid-cols-2">
        <PreviewPane preview={preview} error={error} />
        <div className="flex min-h-[480px] flex-col lg:min-h-0">
          <HtmlEditor
            templateKey={selectedKey}
            value={draft.html}
            onChange={(html) => updateDraft({ html })}
          />
        </div>
      </div>

      <VersionsDialog
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        onLoad={(v) => {
          loadVersion(v);
          toast.info("Version loaded. Save to restore it.");
        }}
      />

      <SendEmailDialog
        open={sendOpen}
        onOpenChange={setSendOpen}
        templateKey={selectedKey}
        templateName={current.template.name}
        hasUnsavedEdits={dirty}
      />

      <SendDecisionsDialog
        open={decisionsOpen}
        onOpenChange={setDecisionsOpen}
        initialMode={
          selectedKey === "decisions_released" ? "announcement" : "decision"
        }
      />

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {draft.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              The email and its history are deleted for good.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={deleteCampaign}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function Field({
  id,
  label,
  children,
}: {
  id: string;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}
