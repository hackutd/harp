import { IconChevronLeft, IconEye } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";

import { ResumePreviewDialog } from "@/components/ResumePreviewDialog";
import { errorAlert, getRequest } from "@/shared/lib/api";
import { resolveResumeSectionId } from "@/shared/lib/schema-utils";
import type { Application, ApplicationStatus } from "@/types";

import { requestResumeDownloadURL } from "../apply/api";
import { ApplicationSummary } from "../apply/components/ApplicationSummary";
import {
  STATUS_LABELS,
  STATUS_MESSAGES,
  STATUS_PILL_CLASSES,
} from "../components/applicationStatus";
import { StatusDetailSkeleton } from "../components/StatusDetailSkeleton";

// Friendly headline for the result card, mirroring the RSVP pages'
// "You're in!" / "All set!" pattern.
const STATUS_HEADLINES: Record<ApplicationStatus, string> = {
  draft: "Still in progress",
  submitted: "Application received",
  accepted: "Congratulations!",
  rejected: "Thank you for applying",
  waitlisted: "You're on the waitlist",
};

/** Read-only view of the hacker's submitted application, opened from the status cards. */
export default function ApplicationDetailPage() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [application, setApplication] = useState<Application | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const loadData = async () => {
      const res = await getRequest<Application>(
        "/applications/me",
        "application",
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (res.status === 200 && res.data) {
        setApplication(res.data);
      } else if (res.status === 404) {
        // No application — nothing to review here.
        navigate("/app", { replace: true });
        return;
      } else {
        errorAlert(res);
      }
      setLoading(false);
    };
    loadData();
    return () => controller.abort();
  }, [navigate]);

  if (loading) {
    return (
      <StatusDetailSkeleton
        className="hacker-card-surfaces"
        cardClassName="border-0"
      />
    );
  }

  if (!application) return null;

  const schema = application.application_schema ?? [];
  const hasResume = Boolean(application.resume_path);
  const resumeSectionId = resolveResumeSectionId(schema);

  return (
    <div className="hacker-card-surfaces mx-auto flex max-w-2xl flex-col gap-3 px-5 pt-4 pb-8 md:max-w-5xl md:flex-row md:items-start md:gap-2 md:px-8">
      <button
        type="button"
        onClick={() => navigate("/app")}
        aria-label="Back"
        className="-ml-3 flex size-9 shrink-0 items-center justify-center rounded-full text-ink transition-transform hover:-translate-x-1 2xl:-ml-10"
      >
        <IconChevronLeft className="size-5" strokeWidth={1.75} />
      </button>

      <div className="min-w-0 flex-1">
        {/* Result card */}
        <div className="hacker-application-card rounded-xl bg-surface p-5">
          <span className={STATUS_PILL_CLASSES[application.status]}>
            {STATUS_LABELS[application.status]}
          </span>
          <h1 className="mt-3 text-xl font-light tracking-tight text-ink">
            {STATUS_HEADLINES[application.status]}
          </h1>
          <p className="mt-2 text-sm font-light text-ink/65">
            {STATUS_MESSAGES[application.status]}
          </p>
        </div>

        {/* Full application answers */}
        {schema.length > 0 && (
          <section className="mt-5">
            <h2 className="mb-3 text-sm font-medium text-ink/65">
              Your submission
            </h2>
            <ApplicationSummary
              schema={schema}
              responses={application.responses ?? {}}
              hasResume={hasResume}
              resumeSectionId={resumeSectionId}
              cardClassName="border-0 bg-surface"
            />
          </section>
        )}

        {/* Resume quick view */}
        {hasResume && (
          <section className="mt-5">
            <h2 className="mb-3 text-sm font-medium text-ink/65">Resume</h2>
            <ResumePreviewDialog
              loadUrl={requestResumeDownloadURL}
              tone="hacker"
              trigger={
                <button
                  type="button"
                  className="flex w-full items-center justify-between rounded-xl bg-surface px-5 py-4 text-left transition-colors hover:bg-surface-2"
                >
                  <div>
                    <p className="text-sm font-normal text-ink">Resume</p>
                    <p className="text-xs font-light text-ink/65">
                      Tap to preview
                    </p>
                  </div>
                  <IconEye className="size-4.5 text-ink/65" strokeWidth={1.5} />
                </button>
              }
            />
          </section>
        )}
      </div>
    </div>
  );
}
