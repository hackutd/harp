import { IconArrowsMaximize, IconClipboardText } from "@tabler/icons-react";
import { memo } from "react";

import { Badge } from "@/components/ui/badge";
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
import { PriorityBadge, UnreleasedBadge } from "@/pages/admin/_shared";
import { useRedactApplicants } from "@/shared/hooks";
import { aiOnlyScore, formatAIScore } from "@/shared/lib/ai-assessment";
import { formatApplicantLabel, maskEmail } from "@/shared/lib/redaction";
import { usePointsConfigStore } from "@/shared/stores";

import type { ApplicationListItem } from "../types";
import { formatCheckIn, formatName, getStatusColor } from "../utils";

interface ApplicationsTableProps {
  applications: ApplicationListItem[];
  loading: boolean;
  selectedId: string | null;
  onSelectApplication: (id: string) => void;
  /**
   * Rows ticked to give up their spot; null hides the checkbox column. Only
   * released acceptances still pending an RSVP get a checkbox.
   */
  checkedIds?: ReadonlySet<string> | null;
  onCheckedChange?: (ids: string[], checked: boolean) => void;
  /** Opens the grading page at this application; omitted hides the shortcut. */
  onGrade?: (id: string) => void;
}

// Only a released acceptance can be given up: the hacker never saw the rest.
function isForfeitable(app: ApplicationListItem): boolean {
  return app.released_status === "accepted" && app.rsvp_status === "pending";
}

export const ApplicationsTable = memo(function ApplicationsTable({
  applications,
  loading,
  selectedId,
  onSelectApplication,
  checkedIds = null,
  onCheckedChange,
  onGrade,
}: ApplicationsTableProps) {
  const pointsName = usePointsConfigStore((s) => s.pointsName);
  const redact = useRedactApplicants();
  const pageIds = applications.filter(isForfeitable).map((a) => a.id);
  const checkedOnPage = checkedIds
    ? pageIds.filter((id) => checkedIds.has(id)).length
    : 0;

  return (
    <div className="relative overflow-auto h-full p-6 pt-0">
      {loading && (
        <div className="absolute inset-0 bg-background/50 z-10 animate-pulse" />
      )}
      <Table className="border-collapse table-fixed min-w-[1760px] [&_th]:border-r [&_th]:border-border [&_td]:border-r [&_td]:border-border [&_th:last-child]:border-r-0 [&_td:last-child]:border-r-0 [&_th]:overflow-hidden [&_th]:text-ellipsis [&_td]:overflow-hidden [&_td]:text-ellipsis">
        <TableHeader className="sticky top-0 bg-card z-10">
          <TableRow>
            {checkedIds && (
              <TableHead className="w-10">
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
                    onCheckedChange?.(pageIds, checked === true)
                  }
                />
              </TableHead>
            )}
            <TableHead className="w-46">Status</TableHead>
            <TableHead className="w-28">RSVP</TableHead>
            <TableHead className="w-36">Checked in</TableHead>
            <TableHead className="w-28">Travel RSVP</TableHead>
            <TableHead className="w-48">
              {redact ? "Applicant" : "Name"}
            </TableHead>
            <TableHead className="w-56">Email</TableHead>
            <TableHead className="w-36">Phone</TableHead>
            <TableHead className="w-16">Age</TableHead>
            <TableHead className="w-32">Country</TableHead>
            <TableHead className="w-28">Gender</TableHead>
            <TableHead className="w-48">University</TableHead>
            <TableHead className="w-40">Major</TableHead>
            <TableHead className="w-40">Level of Study</TableHead>
            <TableHead className="w-28">Hackathons</TableHead>
            <TableHead className="w-28">Submitted</TableHead>
            <TableHead className="w-28">Created</TableHead>
            <TableHead className="w-28">Updated</TableHead>
            <TableHead className="w-24">AI score</TableHead>
            <TableHead className="w-24">{pointsName}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {applications.length === 0 ? (
            <TableRow>
              <TableCell
                colSpan={checkedIds ? 20 : 19}
                className="text-center text-muted-foreground"
              >
                No applications found
              </TableCell>
            </TableRow>
          ) : (
            applications.map((app) => {
              const name = redact
                ? formatApplicantLabel(app.id)
                : formatName(app.first_name, app.last_name, app.email);
              const email = redact ? maskEmail(app.email) : app.email;
              const phone = redact ? "•••" : (app.phone ?? "-");

              const isSelected = selectedId === app.id;

              return (
                <TableRow
                  key={app.id}
                  data-state={isSelected ? "selected" : undefined}
                  onClick={() => onSelectApplication(app.id)}
                  className="group cursor-pointer hover:bg-muted [&>td]:py-3"
                >
                  {checkedIds && (
                    // stopPropagation: ticking must not open the row
                    <TableCell onClick={(e) => e.stopPropagation()}>
                      {isForfeitable(app) && (
                        <Checkbox
                          aria-label={`Select ${name}`}
                          checked={checkedIds.has(app.id)}
                          onCheckedChange={(checked) =>
                            onCheckedChange?.([app.id], checked === true)
                          }
                        />
                      )}
                    </TableCell>
                  )}
                  <TableCell className="relative">
                    <div className="flex items-center gap-1.5">
                      <Badge className={getStatusColor(app.status)}>
                        {app.status}
                      </Badge>
                      <PriorityBadge submittedAt={app.submitted_at} />
                      <UnreleasedBadge
                        status={app.status}
                        releasedStatus={app.released_status}
                      />
                    </div>
                    <span className="absolute left-2 top-1/2 z-10 -translate-y-1/2 rounded-md p-1 opacity-0 backdrop-blur-sm transition-opacity group-hover:opacity-100">
                      <IconArrowsMaximize className="h-4 w-4 text-muted-foreground" />
                    </span>
                  </TableCell>
                  <TableCell>
                    {/* rsvp_status defaults to pending on every row, so it
                        only means something once the hacker is accepted. */}
                    {app.status === "accepted" ? (
                      <Badge className={getStatusColor(app.rsvp_status)}>
                        {app.rsvp_status}
                      </Badge>
                    ) : (
                      <span className="text-muted-foreground">-</span>
                    )}
                  </TableCell>
                  <TableCell
                    title={
                      app.checked_in_at
                        ? new Date(app.checked_in_at).toLocaleString()
                        : undefined
                    }
                  >
                    {app.checked_in_at ? (
                      formatCheckIn(app.checked_in_at)
                    ) : (
                      <span className="text-muted-foreground">-</span>
                    )}
                  </TableCell>
                  <TableCell>
                    {app.travel_status === "not_requested" ? (
                      <span className="text-muted-foreground">-</span>
                    ) : (
                      <Badge className={getStatusColor(app.travel_rsvp_status)}>
                        {app.travel_rsvp_status}
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="relative" title={name}>
                    {name}
                    {/* The row opens the side panel; this shortcut, shown on
                        hover at the right of the name, jumps straight to
                        grading them (as in the reviews table). */}
                    {onGrade && (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <button
                            type="button"
                            aria-label={`Grade ${name}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              onGrade(app.id);
                            }}
                            className="absolute right-2 top-1/2 z-10 -translate-y-1/2 rounded-md border border-border/60 bg-background/70 p-1.5 text-foreground opacity-0 shadow-sm backdrop-blur-md backdrop-saturate-150 transition-[opacity,color,background-color] hover:bg-background/90 hover:text-primary focus-visible:opacity-100 group-hover:opacity-100"
                          >
                            <IconClipboardText className="h-4 w-4" />
                          </button>
                        </TooltipTrigger>
                        <TooltipContent>Grade</TooltipContent>
                      </Tooltip>
                    )}
                  </TableCell>
                  <TableCell title={email}>{email}</TableCell>
                  <TableCell title={redact ? undefined : phone}>
                    {phone}
                  </TableCell>
                  <TableCell>{app.age ?? "-"}</TableCell>
                  <TableCell title={app.country_of_residence ?? undefined}>
                    {app.country_of_residence ?? "-"}
                  </TableCell>
                  <TableCell title={app.gender ?? undefined}>
                    {app.gender ?? "-"}
                  </TableCell>
                  <TableCell title={app.university ?? undefined}>
                    {app.university ?? "-"}
                  </TableCell>
                  <TableCell title={app.major ?? undefined}>
                    {app.major ?? "-"}
                  </TableCell>
                  <TableCell title={app.level_of_study ?? undefined}>
                    {app.level_of_study ?? "-"}
                  </TableCell>
                  <TableCell>{app.hackathons_attended ?? "-"}</TableCell>
                  <TableCell>
                    {app.submitted_at
                      ? new Date(app.submitted_at).toLocaleDateString()
                      : "-"}
                  </TableCell>
                  <TableCell>
                    {new Date(app.created_at).toLocaleDateString()}
                  </TableCell>
                  <TableCell>
                    {new Date(app.updated_at).toLocaleDateString()}
                  </TableCell>
                  <TableCell>
                    {aiOnlyScore(app) != null
                      ? formatAIScore(aiOnlyScore(app))
                      : "-"}
                  </TableCell>
                  <TableCell className="tabular-nums">{app.points}</TableCell>
                </TableRow>
              );
            })
          )}
        </TableBody>
      </Table>
    </div>
  );
});
