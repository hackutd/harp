import type { ReactNode } from "react";
import { memo } from "react";

import { ResumeInlinePreview } from "@/components/ResumeInlinePreview";
import { Skeleton } from "@/components/ui/skeleton";
import { fetchApplicationResumeURL } from "@/pages/admin/all-applicants/api";
import {
  SchemaDetailRenderer,
  TimelineSection,
} from "@/pages/admin/all-applicants/components/detail-sections";
import { useRedactApplicants } from "@/shared/hooks";
import type { Application } from "@/types";

interface GradingDetailsPanelProps {
  application: Application | null;
  loading: boolean;
  children?: ReactNode;
}

export const GradingDetailsPanel = memo(function GradingDetailsPanel({
  application,
  loading,
  children,
}: GradingDetailsPanelProps) {
  const redact = useRedactApplicants();

  if (loading) {
    return (
      <div className="space-y-8 p-8">
        {[...Array(4)].map((_, i) => (
          <div key={i} className="space-y-2">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-5 w-full" />
            <Skeleton className="h-5 w-3/4" />
          </div>
        ))}
      </div>
    );
  }

  if (!application) return null;

  return (
    <div className="space-y-8 p-8 pb-10 text-base">
      {/* Inline and first, not behind a button: graders read it for every
          applicant before the answers. */}
      {!redact && application.resume_path && (
        <ResumeInlinePreview
          key={application.id}
          applicationId={application.id}
          loadUrl={fetchApplicationResumeURL}
        />
      )}
      <SchemaDetailRenderer application={application} />
      <TimelineSection application={application} />
      {children}
    </div>
  );
});
