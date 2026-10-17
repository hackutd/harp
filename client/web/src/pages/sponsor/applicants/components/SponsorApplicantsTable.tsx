import {
  IconClipboardText,
  IconFileText,
  IconStar,
  IconStarFilled,
} from "@tabler/icons-react";
import { memo } from "react";

import { Checkbox } from "@/components/ui/checkbox";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { PriorityBadgeFor } from "@/pages/admin/_shared";
import { formatResponseValue } from "@/shared/lib/schema-utils";
import type { ApplicationSchemaField } from "@/types";

import type { SponsorApplicant } from "../types";
import { applicantName } from "../utils";

function cellValue(value: unknown, field: ApplicationSchemaField): string {
  if (value === null || value === undefined || value === "") return "-";
  return formatResponseValue(value, field);
}

interface SponsorApplicantsTableProps {
  applicants: SponsorApplicant[];
  fields: ApplicationSchemaField[];
  loading: boolean;
  /** Marks rows submitted by it as priority; null when none is set. */
  priorityDeadline: Date | null;
  selectedId: string | null;
  onSelectApplicant: (id: string) => void;
  /** Opens the grading view on one applicant. */
  onGrade: (id: string) => void;
  /** Rows ticked for a bulk export. */
  checkedIds: ReadonlySet<string>;
  onCheckedChange: (ids: string[], checked: boolean) => void;
  /** Null for a super admin preview, which cannot star. */
  onToggleStar: ((id: string, starred: boolean) => void) | null;
  /** Null for a super admin preview, which cannot mark viewed. */
  onToggleViewed: ((id: string, viewed: boolean) => void) | null;
  emptyMessage?: string;
}

export const SponsorApplicantsTable = memo(function SponsorApplicantsTable({
  applicants,
  fields,
  loading,
  priorityDeadline,
  selectedId,
  onSelectApplicant,
  onGrade,
  checkedIds,
  onCheckedChange,
  onToggleStar,
  onToggleViewed,
  emptyMessage = "No applicants found",
}: SponsorApplicantsTableProps) {
  const pageIds = applicants.map((a) => a.id);
  const checkedOnPage = pageIds.filter((id) => checkedIds.has(id)).length;

  return (
    <div className="relative overflow-auto h-full p-6 pt-0 max-md:pb-[calc(6rem+env(safe-area-inset-bottom))]">
      {loading && (
        <div className="absolute inset-0 bg-background/50 z-10 animate-pulse" />
      )}
      <Table className="border-collapse table-fixed min-w-[900px] [&_th]:border-r [&_th]:border-border [&_td]:border-r [&_td]:border-border [&_th:last-child]:border-r-0 [&_td:last-child]:border-r-0 [&_th]:overflow-hidden [&_th]:text-ellipsis [&_td]:overflow-hidden [&_td]:text-ellipsis">
        <TableHeader className="sticky top-0 bg-card z-10">
          <TableRow>
            <TableHead className="w-10" data-tour="select">
              <Checkbox
                aria-label="Select everyone on this page"
                disabled={pageIds.length === 0}
                checked={
                  checkedOnPage === 0
                    ? false
                    : checkedOnPage === pageIds.length
                      ? true
                      : "indeterminate"
                }
                onCheckedChange={(checked) =>
                  onCheckedChange(pageIds, checked === true)
                }
              />
            </TableHead>
            <TableHead className="w-14">Star</TableHead>
            <TableHead className="w-20">Viewed</TableHead>
            <TableHead className="w-48">Name</TableHead>
            <TableHead className="w-56">Email</TableHead>
            <TableHead className="w-28">Checked in</TableHead>
            <TableHead className="w-20">Resume</TableHead>
            {fields.map((field) => (
              <TableHead key={field.id} className="w-44" title={field.label}>
                {field.label}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {applicants.map((applicant) => {
            const name = applicantName(applicant);
            return (
              <TableRow
                key={applicant.id}
                data-state={
                  selectedId === applicant.id ? "selected" : undefined
                }
                onClick={() => onSelectApplicant(applicant.id)}
                data-viewed={applicant.viewed || undefined}
                className="group cursor-pointer hover:bg-muted [&>td]:py-3 data-[viewed]:text-muted-foreground"
              >
                {/* stopPropagation: these controls must not open the row */}
                <TableCell onClick={(e) => e.stopPropagation()}>
                  <Checkbox
                    aria-label={`Select ${name}`}
                    checked={checkedIds.has(applicant.id)}
                    onCheckedChange={(checked) =>
                      onCheckedChange([applicant.id], checked === true)
                    }
                  />
                </TableCell>
                <TableCell onClick={(e) => e.stopPropagation()}>
                  <StarButton
                    name={name}
                    starred={applicant.starred}
                    onToggle={
                      onToggleStar &&
                      (() => onToggleStar(applicant.id, !applicant.starred))
                    }
                  />
                </TableCell>
                <TableCell onClick={(e) => e.stopPropagation()}>
                  <Checkbox
                    aria-label={
                      applicant.viewed
                        ? `Mark ${name} not viewed`
                        : `Mark ${name} viewed`
                    }
                    checked={applicant.viewed}
                    disabled={!onToggleViewed}
                    onCheckedChange={(checked) =>
                      onToggleViewed?.(applicant.id, checked === true)
                    }
                  />
                </TableCell>
                <TableCell className="relative" title={name}>
                  <span className="flex items-center gap-2">
                    <span className="truncate">{name}</span>
                    <PriorityBadgeFor
                      submittedAt={applicant.submitted_at}
                      deadline={priorityDeadline}
                      className="ml-auto shrink-0"
                    />
                  </span>
                  {/* The row opens the side panel; this shortcut, shown on
                      hover, jumps straight to grading them instead. */}
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        aria-label={`Grade ${name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onGrade(applicant.id);
                        }}
                        // No grading on phones.
                        className="max-md:hidden absolute right-2 top-1/2 z-10 -translate-y-1/2 rounded-md border border-border/60 bg-background/70 p-1.5 text-foreground opacity-0 shadow-sm backdrop-blur-md backdrop-saturate-150 transition-[opacity,color,background-color] hover:bg-background/90 hover:text-primary focus-visible:opacity-100 group-hover:opacity-100"
                      >
                        <IconClipboardText className="h-4 w-4" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent>Grade</TooltipContent>
                  </Tooltip>
                </TableCell>
                <TableCell title={applicant.email}>{applicant.email}</TableCell>
                <TableCell>
                  {applicant.checked_in ? (
                    "Yes"
                  ) : (
                    <span className="text-muted-foreground">-</span>
                  )}
                </TableCell>
                <TableCell>
                  {applicant.has_resume ? (
                    <IconFileText
                      aria-label="Has resume"
                      className="size-4 text-muted-foreground"
                    />
                  ) : (
                    <span className="text-muted-foreground">-</span>
                  )}
                </TableCell>
                {fields.map((field) => {
                  const value = cellValue(applicant.responses[field.id], field);
                  return (
                    <TableCell key={field.id} title={value}>
                      {value}
                    </TableCell>
                  );
                })}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      {/* Outside the table, which is wider than the view, so the message
          centres on what is visible; sticky keeps it there when scrolled. */}
      {applicants.length === 0 && (
        <p className="sticky left-0 py-10 text-center text-sm text-muted-foreground">
          {emptyMessage}
        </p>
      )}
    </div>
  );
});

function StarButton({
  name,
  starred,
  onToggle,
}: {
  name: string;
  starred: boolean;
  onToggle: (() => void) | null;
}) {
  const Icon = starred ? IconStarFilled : IconStar;
  return (
    <button
      type="button"
      aria-label={starred ? `Unstar ${name}` : `Star ${name}`}
      aria-pressed={starred}
      disabled={!onToggle}
      onClick={onToggle ?? undefined}
      className="flex rounded-md p-0.5 text-muted-foreground hover:text-foreground disabled:pointer-events-none disabled:opacity-40 data-[starred=true]:text-amber-500"
      data-starred={starred}
      data-tour="star"
    >
      <Icon className="size-4" />
    </button>
  );
}
