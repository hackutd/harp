import { useEffect, useMemo, useState } from "react";
import { FormProvider, useForm } from "react-hook-form";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { useIsMobile } from "@/shared/hooks";
import { errorAlert } from "@/shared/lib/api";
import {
  collectIncompleteSections,
  scrollToFirstInvalidField,
  summarizeIncomplete,
} from "@/shared/lib/form-errors";
import type { PrintJob } from "@/shared/lib/prints";
import {
  buildDefaultValues,
  buildSchemaResolver,
  deriveSections,
  groupFieldsBySection,
} from "@/shared/lib/schema-utils";

import { SchemaStepRenderer } from "../../../apply/steps/SchemaStepRenderer";
import { QuantityStepper } from "../../components/ItemCard";
import { TeamEmailsField } from "../../components/TeamEmailsField";
import { useTeamEmails } from "../../useTeamEmails";
import {
  createPrintJob,
  replacePrintFile,
  replyPrintJob,
  uploadStl,
} from "../api";
import type { PrintsPageData } from "../types";
import { printBlockedReason } from "../utils";
import { PrinterStrip } from "./PrinterStrip";
import { PrintMessages } from "./PrintMessages";
import { type PickedStl, StlPicker } from "./StlPicker";

interface PrintRequestSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  page: PrintsPageData;
  userEmail: string;
  /** Teammates from the last request or print, offered as a shortcut. */
  suggestedTeam: string[];
  /** A print the desk sent back: the sheet takes a fixed file, a note, or both. */
  fixing: PrintJob | null;
  onSaved: (job: PrintJob) => void;
}

export function PrintRequestSheet({
  open,
  onOpenChange,
  page,
  userEmail,
  suggestedTeam,
  fixing,
  onSaved,
}: PrintRequestSheetProps) {
  const isMobile = useIsMobile();
  const [picked, setPicked] = useState<PickedStl | null>(null);
  const [copies, setCopies] = useState(1);
  const [submitting, setSubmitting] = useState(false);
  // The note to the desk with a fix; on its own, it keeps the file.
  const [note, setNote] = useState("");
  // How much of the file has gone up; null before the upload starts.
  const [progress, setProgress] = useState<number | null>(null);
  const team = useTeamEmails(userEmail, page.max_team_size);
  const { schema } = page;
  // A fix re-uploads a print already in line, so only a new one is limited.
  const blockedReason = fixing ? null : printBlockedReason(page);
  // The printers running the team's prints, marked as theirs.
  const myPrinters = new Set(
    page.jobs.flatMap((j) =>
      j.status === "printing" && j.printer_id ? [j.printer_id] : [],
    ),
  );

  const sections = useMemo(() => deriveSections(schema), [schema]);
  const grouped = useMemo(() => groupFieldsBySection(schema), [schema]);
  const resolver = useMemo(() => buildSchemaResolver(schema), [schema]);
  const form = useForm({
    resolver,
    defaultValues: buildDefaultValues(schema),
    mode: "onTouched",
  });

  useEffect(() => {
    form.reset(buildDefaultValues(schema));
  }, [form, schema]);

  const send = async (values: Record<string, unknown>) => {
    const message = fixing ? note.trim() : "";
    let res;
    if (!picked) {
      // A note alone keeps the file: nothing to upload.
      if (!fixing || !message) return;
      setSubmitting(true);
      res = await replyPrintJob(fixing.id, message);
    } else {
      const teammates = fixing ? [] : team.commit();
      if (!teammates) return;

      setSubmitting(true);
      setProgress(null);
      const upload = await uploadStl(
        picked.file,
        picked.picture,
        page.max_file_bytes,
        setProgress,
      );
      if (upload.status !== 200 || !upload.data) {
        setSubmitting(false);
        errorAlert(upload);
        return;
      }
      setProgress(1);
      const { file_path } = upload.data;
      if (fixing) {
        res = await replacePrintFile(
          fixing.id,
          file_path,
          picked.file.name,
          message,
        );
      } else {
        const fieldIds = new Set(schema.map((f) => f.id));
        const responses = Object.fromEntries(
          Object.entries(values).filter(([key]) => fieldIds.has(key)),
        );
        res = await createPrintJob({
          file_path,
          file_name: picked.file.name,
          copies,
          team_emails: teammates,
          responses,
        });
      }
    }
    setSubmitting(false);
    if ((res.status === 200 || res.status === 201) && res.data) {
      toast.success(
        !fixing
          ? "Print sent. We'll let your team know as it moves along."
          : picked
            ? "Fixed file sent. The desk will take another look."
            : "Reply sent. The desk will take another look.",
      );
      setPicked(null);
      setCopies(1);
      setNote("");
      team.reset();
      form.reset(buildDefaultValues(schema));
      onSaved(res.data.job);
    } else {
      // The server names the reason: closed, not checked in, a teammate
      // without an RSVP, too many prints in progress, a broken file.
      errorAlert(res);
    }
  };

  const submit = fixing
    ? (e: React.FormEvent) => {
        e.preventDefault();
        void send({});
      }
    : form.handleSubmit(send, (errors) => {
        toast.error(
          summarizeIncomplete(collectIncompleteSections(schema, errors)),
        );
        scrollToFirstInvalidField();
      });

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side={isMobile ? "bottom" : "right"}
        onOpenAutoFocus={(e) => e.preventDefault()}
        className={
          isMobile
            ? "max-h-[90svh] overflow-y-auto rounded-t-xl p-5 pb-8"
            : "w-full overflow-y-auto p-6 sm:max-w-lg"
        }
      >
        <SheetTitle className="text-xl font-light tracking-tight">
          {fixing ? "Fix or reply" : "Send a 3D print"}
        </SheetTitle>
        <SheetDescription className="text-sm font-light text-ink/65">
          {fixing ? (
            `For ${fixing.file_name}. Send a fixed file, a reply, or both. It goes back to the desk for review and keeps its place in line.`
          ) : (
            <>
              <span className="font-semibold">ECSW 1.160 - Workshop</span>{" "}
              checks every file before it goes in the queue.
            </>
          )}
        </SheetDescription>

        {blockedReason && (
          <p className="mt-4 rounded-xl border border-ink/10 p-4 text-sm font-light text-ink/85">
            {blockedReason}
          </p>
        )}
        {!fixing && (
          <div className="mt-5">
            <PrinterStrip printers={page.printers} mine={myPrinters} />
          </div>
        )}

        {fixing && (
          <PrintMessages job={fixing} className="mt-4">
            <Textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={1000}
              placeholder="Reply to the desk"
              aria-label="Reply to the print desk"
              className="min-h-20 resize-none rounded-2xl shadow-none focus-visible:border-ink/40 focus-visible:ring-0"
            />
          </PrintMessages>
        )}

        <FormProvider {...form}>
          <form onSubmit={submit} className="mt-6 space-y-8">
            <StlPicker
              value={picked}
              onChange={setPicked}
              bed={page.bed}
              maxBytes={page.max_file_bytes}
            />

            {!fixing && (
              <>
                <section className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-medium text-ink/65">Copies</h3>
                    <p className="mt-1 text-xs font-light text-ink/55">
                      Up to {page.max_copies} of the same model.
                    </p>
                  </div>
                  <QuantityStepper
                    name="copy"
                    quantity={copies}
                    min={1}
                    max={page.max_copies}
                    onChange={setCopies}
                  />
                </section>

                <TeamEmailsField
                  team={team}
                  userEmail={userEmail}
                  suggested={suggestedTeam}
                  description="Use the email each teammate signs in to Harp with. Everyone listed gets updates and can pick it up."
                />

                {sections.map((section) => (
                  <SchemaStepRenderer
                    key={section.id}
                    sectionLabel={section.label}
                    fields={grouped[section.id] ?? []}
                    headingClassName="text-lg"
                    dense
                  />
                ))}
              </>
            )}

            <Button
              type="submit"
              loading={submitting}
              disabled={
                fixing ? !picked && !note.trim() : !picked || !!blockedReason
              }
              className="h-12 w-full rounded-full bg-tide text-sm font-normal text-white tabular-nums hover:bg-tide-hover"
            >
              {!submitting
                ? !fixing
                  ? "Send print"
                  : picked
                    ? "Send fixed file"
                    : "Send reply"
                : !picked
                  ? "Sending your reply…"
                  : progress === null
                    ? "Preparing your file…"
                    : progress < 1
                      ? `Uploading ${Math.round(progress * 100)}%`
                      : "Checking your file…"}
            </Button>
          </form>
        </FormProvider>
      </SheetContent>
    </Sheet>
  );
}
