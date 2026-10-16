import { memo } from "react";

import { ResumeInlinePreview } from "@/components/ResumeInlinePreview";
import { Skeleton } from "@/components/ui/skeleton";
import { SchemaDetailRenderer } from "@/pages/admin/all-applicants/components/detail-sections";
import type { ApplicationSchemaField } from "@/types";

import { fetchSponsorResumeURL } from "../../applicants/api";
import type { SponsorApplicant } from "../../applicants/types";

interface SponsorGradingDetailsProps {
  applicant: SponsorApplicant | null;
  fields: ApplicationSchemaField[];
  loading: boolean;
}

/**
 * The left two thirds of the grading page: the answers a sponsor may see,
 * the resume, and the applicant's contact details. Laid out like the admin
 * GradingDetailsPanel.
 */
export const SponsorGradingDetails = memo(function SponsorGradingDetails({
  applicant,
  fields,
  loading,
}: SponsorGradingDetailsProps) {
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

  if (!applicant) return null;

  return (
    <div className="space-y-8 p-8 pb-10 text-base">
      {/* Resume first: it is what sponsors read before anything else. */}
      {applicant.has_resume ? (
        <ResumeInlinePreview
          key={applicant.id}
          applicationId={applicant.id}
          loadUrl={fetchSponsorResumeURL}
        />
      ) : (
        <div>
          <h4 className="mb-2 text-sm font-semibold">Resume</h4>
          <p className="text-sm text-muted-foreground">No resume uploaded</p>
        </div>
      )}

      <SchemaDetailRenderer
        application={{
          application_schema: fields,
          responses: applicant.responses,
        }}
      />

      <div>
        <h3 className="mb-2 text-sm font-medium text-muted-foreground">
          Applicant details
        </h3>
        <div className="grid grid-cols-2 gap-y-2 text-sm">
          <span className="text-muted-foreground">Email</span>
          <span className="truncate">{applicant.email}</span>
          <span className="text-muted-foreground">Checked in</span>
          <span>{applicant.checked_in ? "Yes" : "No"}</span>
          <span className="text-muted-foreground">Application ID</span>
          <span className="font-mono text-xs">{applicant.id}</span>
        </div>
      </div>
    </div>
  );
});
