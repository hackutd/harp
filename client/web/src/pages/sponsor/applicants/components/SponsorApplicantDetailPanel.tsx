import {
  IconChevronLeft,
  IconChevronRight,
  IconClipboardText,
  IconEye,
  IconEyeCheck,
  IconFileText,
  IconStar,
  IconStarFilled,
  IconX,
} from "@tabler/icons-react";
import { memo } from "react";

import { ResumePreviewDialog } from "@/components/ResumePreviewDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { PriorityBadgeFor } from "@/pages/admin/_shared";
import { SchemaDetailRenderer } from "@/pages/admin/all-applicants/components/detail-sections/SchemaDetailRenderer";
import type { ApplicationSchemaField } from "@/types";

import { fetchSponsorResumeURL } from "../api";
import type { SponsorApplicant } from "../types";
import { applicantName } from "../utils";
import { SponsorNotesSection } from "./SponsorNotesSection";

interface SponsorApplicantDetailPanelProps {
  applicant: SponsorApplicant | null;
  fields: ApplicationSchemaField[];
  loading: boolean;
  /** Marks the applicant priority when they submitted by it. */
  priorityDeadline: Date | null;
  error: string | null;
  open: boolean;
  onClose: () => void;
  starred: boolean;
  /** Null for a super admin preview, which has no team to star or note for. */
  onToggleStar: (() => void) | null;
  viewed: boolean;
  /** Null for a super admin preview, which cannot mark viewed. */
  onToggleViewed: (() => void) | null;
  /** Opens the grading view on this applicant. */
  onGrade: () => void;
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
    priorityDeadline,
    error,
    open,
    onClose,
    starred,
    onToggleStar,
    viewed,
    onToggleViewed,
    onGrade,
    canPrevious,
    canNext,
    onPrevious,
    onNext,
  }: SponsorApplicantDetailPanelProps) {
    return (
      <Sheet open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
        <SheetContent
          showCloseButton={false}
          className="w-full gap-0 p-0 sm:max-w-3xl"
        >
          {/* The round close the Settings dialog and Notifications page use. */}
          <SheetClose className="absolute top-2.5 right-3 z-10 flex size-10 items-center justify-center rounded-full bg-surface text-ink transition-colors outline-none hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ink/40 theme-light:border theme-light:border-ink/10 max-sm:top-[calc(0.625rem+env(safe-area-inset-top))]">
            <IconX className="size-4.5" strokeWidth={1.75} />
            <span className="sr-only">Close</span>
          </SheetClose>
          <SheetHeader className="border-b px-6 py-4 pr-14 max-sm:pt-[calc(1rem+env(safe-area-inset-top))]">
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
              <div className="flex shrink-0 items-center gap-2">
                {applicant && !loading && (
                  <PriorityBadgeFor
                    submittedAt={applicant.submitted_at}
                    deadline={priorityDeadline}
                  />
                )}
                {applicant && !loading && applicant.checked_in && (
                  <Badge variant="secondary">Checked in</Badge>
                )}
                {applicant && onToggleViewed && (
                  <Button
                    variant="outline"
                    size="sm"
                    aria-pressed={viewed}
                    onClick={onToggleViewed}
                  >
                    {viewed ? (
                      <IconEyeCheck className="size-4 text-primary" />
                    ) : (
                      <IconEye className="size-4" />
                    )}
                    {viewed ? "Viewed" : "Mark viewed"}
                  </Button>
                )}
                {applicant && onToggleStar && (
                  <Button
                    variant="outline"
                    size="sm"
                    aria-pressed={starred}
                    onClick={onToggleStar}
                  >
                    {starred ? (
                      <IconStarFilled className="size-4 text-amber-500" />
                    ) : (
                      <IconStar className="size-4" />
                    )}
                    {starred ? "Starred" : "Star"}
                  </Button>
                )}
                {applicant && !loading && (
                  // No grading on phones.
                  <Button
                    size="sm"
                    className="font-normal max-md:hidden"
                    onClick={onGrade}
                  >
                    <IconClipboardText className="size-4" />
                    Grade
                  </Button>
                )}
              </div>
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
                  {onToggleStar && (
                    <div className="border-t pt-6">
                      <SponsorNotesSection
                        key={applicant.id}
                        applicantId={applicant.id}
                      />
                    </div>
                  )}
                </div>
              ) : null}
            </div>
          </ScrollArea>
        </SheetContent>
      </Sheet>
    );
  },
);
