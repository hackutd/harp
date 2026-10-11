import {
  IconChevronLeft,
  IconChevronRight,
  IconFileText,
} from "@tabler/icons-react";
import { memo } from "react";

import { ResumePreviewDialog } from "@/components/ResumePreviewDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { SchemaDetailRenderer } from "@/pages/admin/all-applicants/components/detail-sections/SchemaDetailRenderer";
import type { ApplicationSchemaField } from "@/types";

import { fetchSponsorResumeURL } from "../api";
import type { SponsorApplicant } from "../types";
import { applicantName } from "../utils";

interface SponsorApplicantDetailPanelProps {
  applicant: SponsorApplicant | null;
  fields: ApplicationSchemaField[];
  loading: boolean;
  error: string | null;
  open: boolean;
  onClose: () => void;
  canPrevious: boolean;
  canNext: boolean;
  onPrevious: () => void;
  onNext: () => void;
}

export const SponsorApplicantDetailPanel = memo(
  function SponsorApplicantDetailPanel({
    applicant,
    fields,
    loading,
    error,
    open,
    onClose,
    canPrevious,
    canNext,
    onPrevious,
    onNext,
  }: SponsorApplicantDetailPanelProps) {
    return (
      <Sheet open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
        <SheetContent className="w-full gap-0 p-0 sm:max-w-3xl">
          <SheetHeader className="border-b px-6 py-4 pr-14">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                {loading ? (
                  <>
                    <Skeleton className="h-6 w-40" />
                    <Skeleton className="mt-2 h-4 w-56" />
                  </>
                ) : applicant ? (
                  <>
                    <SheetTitle className="truncate text-lg">
                      {applicantName(applicant)}
                    </SheetTitle>
                    <SheetDescription className="truncate">
                      {applicant.email}
                    </SheetDescription>
                  </>
                ) : (
                  <SheetTitle className="text-lg">Applicant</SheetTitle>
                )}
              </div>
              {applicant && !loading && applicant.checked_in && (
                <Badge variant="secondary">Checked in</Badge>
              )}
            </div>
          </SheetHeader>

          <div className="flex items-center justify-between border-b px-4 py-2">
            <Button
              variant="ghost"
              size="sm"
              disabled={!canPrevious}
              onClick={onPrevious}
            >
              <IconChevronLeft className="size-4" />
              Previous person
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={!canNext}
              onClick={onNext}
            >
              Next person
              <IconChevronRight className="size-4" />
            </Button>
          </div>

          <ScrollArea className="min-h-0 flex-1">
            <div className="p-6">
              {loading ? (
                <div className="space-y-6 py-2">
                  {[...Array(4)].map((_, i) => (
                    <div key={i} className="space-y-2">
                      <Skeleton className="h-4 w-24" />
                      <Skeleton className="h-5 w-full" />
                      <Skeleton className="h-5 w-3/4" />
                    </div>
                  ))}
                </div>
              ) : error ? (
                <p className="text-muted-foreground" role="alert">
                  {error}
                </p>
              ) : applicant ? (
                <div className="space-y-6 pb-2">
                  <SchemaDetailRenderer
                    application={{
                      application_schema: fields,
                      responses: applicant.responses,
                    }}
                  />
                  <div>
                    <h4 className="text-sm font-semibold mb-2">Resume</h4>
                    {applicant.has_resume ? (
                      <ResumePreviewDialog
                        loadUrl={() => fetchSponsorResumeURL(applicant.id)}
                        trigger={
                          <Button variant="outline" size="sm">
                            <IconFileText className="size-4" />
                            View resume
                          </Button>
                        }
                      />
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        No resume uploaded
                      </p>
                    )}
                  </div>
                </div>
              ) : null}
            </div>
          </ScrollArea>
        </SheetContent>
      </Sheet>
    );
  },
);
