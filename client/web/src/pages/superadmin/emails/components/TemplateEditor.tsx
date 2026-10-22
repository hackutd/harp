import {
  IconChevronDown,
  IconDeviceFloppy,
  IconHistory,
  IconMail,
  IconRestore,
  IconSend,
  IconTrash,
  IconUsers,
} from "@tabler/icons-react";
import { lazy, Suspense, useState } from "react";
import { toast } from "sonner";

import { underlineField } from "@/components/FormDropdown";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/shared/lib/utils";

import { useEmailPreview } from "../hooks/useEmailPreview";
import type { SenderDefaults } from "../hooks/useSenderDefaults";
import { useEmailsStore } from "../store";
import { isDirty, isSendable } from "../utils";
import { AttachmentsField } from "./AttachmentsField";
import { PreviewPane } from "./PreviewPane";
import { SendDecisionsDialog } from "./SendDecisionsDialog";
import { SendEmailDialog } from "./SendEmailDialog";
import { VersionsDialog } from "./VersionsDialog";

// CodeMirror is most of this page's weight; fetch it after the form renders.
const HtmlEditor = lazy(() =>
  import("./HtmlEditor").then((m) => ({ default: m.HtmlEditor })),
);

// The hacker form's underline input, sized to its text (at least 12rem) with a
// blue line that draws left to right on focus. Firefox lacks field-sizing and
// keeps the full column width.
const fieldInput = cn(
  underlineField,
  "h-9 w-auto min-w-48 max-w-full pt-1 pb-1 field-sizing-content",
  "bg-[linear-gradient(var(--color-ice),var(--color-ice))] bg-size-[0%_1px] bg-bottom-left bg-no-repeat bg-origin-border",
  "transition-[background-size] duration-300 ease-out focus:bg-size-[100%_1px] focus-visible:border-ink/10 motion-reduce:transition-none",
);

/** Mount under key={templateKey} so each template starts with a blank preview. */
export function TemplateEditor({
  senderDefaults,
  leading,
}: {
  senderDefaults: SenderDefaults;
  /** Rendered at the start of the header, such as the email list toggle. */
  leading: React.ReactNode;
}) {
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
    return (
      <div className="flex h-full flex-col">
        <div className="box-content flex h-14 shrink-0 items-center gap-3 border-b px-4">
          {leading}
          <Skeleton className="h-5 w-40" />
        </div>
        <Skeleton className="m-4 flex-1" />
      </div>
    );
  }

  const isCampaign = current.kind === "campaign";
  const dirty = isDirty(draft, current.template);
  const isDefault =
    current.default !== null &&
    !isDirty({ ...draft, name: current.default.name }, current.default);

  return (
    <div className="flex h-full flex-col">
      {/* Sized like the grading header so its border meets the sidebar's. */}
      <div className="box-content flex min-h-14 shrink-0 flex-wrap items-center gap-3 border-b px-4">
        {leading}
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-semibold">{draft.name || "Untitled"}</h1>
          <p className="truncate text-xs text-muted-foreground">
            {current.description ||
              "A custom email. Send it to anyone with Send."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 py-2">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="outline"
                size="icon-sm"
                aria-label="History"
                onClick={() => setHistoryOpen(true)}
              >
                <IconHistory className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>History</TooltipContent>
          </Tooltip>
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
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="outline"
                  size="icon-sm"
                  aria-label="Delete"
                  disabled={saving}
                  onClick={() => setDeleteOpen(true)}
                >
                  <IconTrash className="size-4 text-destructive" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Delete</TooltipContent>
            </Tooltip>
          )}
          {dirty && (
            <Button variant="ghost" size="sm" onClick={discardChanges}>
              Discard
            </Button>
          )}
          <Button size="sm" disabled={!dirty || saving} onClick={save}>
            <IconDeviceFloppy className="size-4" />
            {saving ? "Saving…" : "Save"}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="secondary">
                <IconMail className="size-4" />
                {sendingTest ? "Sending…" : "Send"}
                <IconChevronDown className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem disabled={sendingTest} onSelect={sendTest}>
                <IconSend className="size-4" />
                Send test to me
              </DropdownMenuItem>
              {isSendable(current.kind, selectedKey) && (
                <DropdownMenuItem onSelect={() => setSendOpen(true)}>
                  <IconUsers className="size-4" />
                  Filter and send…
                </DropdownMenuItem>
              )}
              {current.kind === "decision" && (
                <DropdownMenuItem onSelect={() => setDecisionsOpen(true)}>
                  <IconUsers className="size-4" />
                  Send decisions…
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <div className="grid flex-1 lg:min-h-[560px] lg:grid-cols-2">
        {/* Left: the fields over the preview. Right: the HTML, full height. */}
        <div className="flex min-h-0 flex-col border-b lg:border-r lg:border-b-0">
          <div className="grid shrink-0 gap-3 border-b p-4 sm:grid-cols-2">
            {isCampaign && (
              <Field id="email-name" label="Name">
                <Input
                  id="email-name"
                  className={fieldInput}
                  value={draft.name}
                  maxLength={100}
                  onChange={(e) => updateDraft({ name: e.target.value })}
                />
              </Field>
            )}
            <Field id="email-subject" label="Subject">
              <Input
                id="email-subject"
                className={fieldInput}
                value={draft.subject}
                maxLength={300}
                onChange={(e) => updateDraft({ subject: e.target.value })}
              />
            </Field>
            <Field id="email-from-name" label="From name">
              <DefaultedInput
                id="email-from-name"
                className={fieldInput}
                value={draft.from_name}
                fallback={senderDefaults.from_name}
                maxLength={100}
                placeholder="The hackathon name"
                onChange={(from_name) => updateDraft({ from_name })}
              />
            </Field>
            <Field id="email-reply-to" label="Reply-to">
              <DefaultedInput
                id="email-reply-to"
                className={fieldInput}
                type="email"
                value={draft.reply_to}
                fallback={senderDefaults.reply_to}
                maxLength={254}
                placeholder="Replies go to the sender"
                onChange={(reply_to) => updateDraft({ reply_to })}
              />
            </Field>
          </div>
          <div className="flex min-h-0 flex-1 flex-col p-4">
            <PreviewPane
              preview={preview}
              error={error}
              actions={
                <>
                  <div className="flex items-center gap-2">
                    <Switch
                      id="email-attach-qr"
                      // Off, it takes the portal sidebar's selected-item fill.
                      className="data-[state=unchecked]:bg-surface-2 dark:data-[state=unchecked]:bg-surface-2"
                      checked={draft.attach_qr}
                      onCheckedChange={(checked) =>
                        updateDraft({ attach_qr: checked })
                      }
                    />
                    <Label htmlFor="email-attach-qr" className="font-light">
                      Attach QR code
                    </Label>
                  </div>
                  <AttachmentsField
                    attachments={draft.attachments}
                    onChange={(attachments) => updateDraft({ attachments })}
                  />
                </>
              }
            />
          </div>
        </div>
        <div className="flex min-h-[480px] flex-col p-4 lg:min-h-0">
          <Suspense fallback={<Skeleton className="min-h-[440px] flex-1" />}>
            <HtmlEditor
              templateKey={selectedKey}
              value={draft.html}
              onChange={(html) => updateDraft({ html })}
            />
          </Suspense>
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
    <div className="flex flex-col gap-0.5">
      <Label htmlFor={id} className="font-light text-ink/85">
        {label}
      </Label>
      {children}
    </div>
  );
}

/**
 * Shows the hackathon's value while the template's is blank. Clearing it, or
 * typing the hackathon's value back, saves blank so the template keeps
 * following the hackathon settings.
 */
function DefaultedInput({
  value,
  fallback,
  onChange,
  ...props
}: Omit<React.ComponentProps<typeof Input>, "value" | "onChange"> & {
  value: string;
  fallback: string;
  onChange: (value: string) => void;
}) {
  // Holds the raw text while focused, so clearing doesn't snap back mid-edit.
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <Input
      {...props}
      value={editing ?? (value || fallback)}
      onFocus={() => setEditing(value || fallback)}
      onBlur={() => setEditing(null)}
      onChange={(e) => {
        setEditing(e.target.value);
        onChange(e.target.value === fallback ? "" : e.target.value);
      }}
    />
  );
}
