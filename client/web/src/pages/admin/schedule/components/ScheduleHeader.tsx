import { IconTrash } from "@tabler/icons-react";
import { type ReactNode, useCallback, useState } from "react";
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
import { JsonPreviewPopover } from "@/pages/admin/_shared";
import { resetHackathon } from "@/pages/superadmin/settings/api";
import { useUserStore } from "@/shared/stores";

import type { ScheduleListResponse } from "../api";

// "2026", or "2026–2027" for an event spanning New Year.
function formatYears(start: string | null, end: string | null) {
  const startYear = start?.slice(0, 4);
  const endYear = end?.slice(0, 4);
  return startYear && endYear && startYear !== endYear
    ? `${startYear}–${endYear}`
    : (startYear ?? endYear);
}

type ScheduleHeaderProps = {
  loading: boolean;
  schedulingEnabled: boolean;
  configuredStartDate: string | null;
  configuredEndDate: string | null;
  onScheduleCleared: () => void;
  /** Shown before the year, e.g. the calendar sidebar toggle. */
  leading?: ReactNode;
};

export function ScheduleHeader({
  loading,
  schedulingEnabled,
  configuredStartDate,
  configuredEndDate,
  onScheduleCleared,
  leading,
}: ScheduleHeaderProps) {
  const [eventCount, setEventCount] = useState(0);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [clearing, setClearing] = useState(false);

  // The reset endpoint is super admin only, so admins would only get a 403.
  const isSuperAdmin = useUserStore((s) => s.user?.role === "super_admin");

  const handleClearSchedule = useCallback(async () => {
    setClearing(true);

    const res = await resetHackathon({ reset_schedule: true });

    if (res.error) {
      toast.error(`Failed to clear the schedule: ${res.error}`);
    } else {
      setEventCount(0);
      onScheduleCleared();
      toast.success("Schedule cleared.");
      setConfirmOpen(false);
    }

    setClearing(false);
  }, [onScheduleCleared]);

  return (
    // Mirrors the sidebar header (py-3 around a 32px row, border-b) so both
    // bottom lines sit at the same height.
    <div className="flex shrink-0 items-center justify-between gap-3 border-b px-4 py-3">
      <div className="flex min-h-8 items-center gap-2 text-sm">
        {leading}
        {loading ? (
          <p className="text-muted-foreground">Loading schedule data...</p>
        ) : schedulingEnabled ? (
          <p className="text-foreground text-lg font-bold">
            {formatYears(configuredStartDate, configuredEndDate)}
          </p>
        ) : (
          <p className="text-destructive">
            Hackathon date range is not configured. Ask a Super Admin to set
            start and end dates in Settings.
          </p>
        )}
      </div>

      <JsonPreviewPopover<ScheduleListResponse>
        path="schedule"
        onLoad={(data) => setEventCount(data.schedule.length)}
        actions={(close) => (
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">
              {eventCount} event{eventCount === 1 ? "" : "s"}
            </span>
            {isSuperAdmin ? (
              <Button
                variant="ghost"
                size="sm"
                type="button"
                // The confirm dialog is portaled outside the popover, so opening
                // it counts as an outside interaction — close the popover first.
                onClick={() => {
                  close();
                  setConfirmOpen(true);
                }}
                disabled={eventCount === 0}
                className="h-7 px-2 text-destructive hover:bg-destructive/10 hover:text-destructive"
              >
                <IconTrash className="mr-1 size-3.5" />
                Clear All
              </Button>
            ) : null}
          </div>
        )}
        footer={
          isSuperAdmin ? (
            <p className="text-xs text-muted-foreground">
              Events created under a previous date range still show up here.
              Clearing removes every event, including those outside the current
              range.
            </p>
          ) : null
        }
      />

      <AlertDialog
        open={confirmOpen}
        onOpenChange={(open) => !clearing && setConfirmOpen(open)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clear the entire schedule?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently deletes all {eventCount} schedule event
              {eventCount === 1 ? "" : "s"} — including any left over from a
              previous date range — along with the notifications attached to
              them. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="cursor-pointer" disabled={clearing}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              className="cursor-pointer bg-destructive text-white hover:bg-destructive/90"
              disabled={clearing}
              onClick={(event) => {
                // Keep the dialog mounted until the request resolves.
                event.preventDefault();
                void handleClearSchedule();
              }}
            >
              {clearing ? "Clearing..." : "Clear Schedule"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
