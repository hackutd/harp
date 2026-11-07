import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";

import { PageLoader } from "@/components/PageLoader";
import { PaginationControls } from "@/components/PaginationControls";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { SearchBar } from "@/pages/admin/_shared";
import { ReviewFilterControls } from "@/pages/superadmin/reviews/components/ReviewFilterControls";
import {
  useAdjacentSelection,
  useDebouncedChange,
  useRedactApplicants,
} from "@/shared/hooks";
import { cn } from "@/shared/lib/utils";
import { usePointsConfigStore, useUserStore } from "@/shared/stores";

import { ApplicationDetailPanel } from "./components/ApplicationDetailPanel";
import { ApplicationsOverview } from "./components/ApplicationsOverview";
import { ApplicationsTable } from "./components/ApplicationsTable";
import { AttendanceFilterTabs } from "./components/AttendanceFilterTabs";
import { FilterModeToggle } from "./components/FilterModeToggle";
import { ForfeitSpotsButton } from "./components/ForfeitSpotsButton";
import { StatusFilterTabs } from "./components/StatusFilterTabs";
import { useApplicationDetail } from "./hooks/useApplicationDetail";
import { useApplicationTimeline } from "./hooks/useApplicationTimeline";
import { useEventTimeline } from "./hooks/useEventTimeline";
import { useApplicationsStore } from "./store";
import type { ApplicationStatus, AttendanceView, FilterMode } from "./types";
import {
  ATTENDANCE_VIEW_FILTERS,
  ATTENDANCE_VIEW_LABELS,
  attendanceViewOf,
  getStatusColor,
  isAttendanceView,
} from "./utils";

// Super admin only, so other admins never download it.
const ReviewsPanel = lazy(
  () => import("@/pages/superadmin/reviews/ReviewsPage"),
);

export default function ApplicantsPage() {
  const applications = useApplicationsStore((s) => s.applications);
  const loading = useApplicationsStore((s) => s.loading);
  const nextCursor = useApplicationsStore((s) => s.nextCursor);
  const prevCursor = useApplicationsStore((s) => s.prevCursor);
  const currentStatus = useApplicationsStore((s) => s.currentStatus);
  const currentRSVPStatus = useApplicationsStore((s) => s.currentRSVPStatus);
  const currentCheckedIn = useApplicationsStore((s) => s.currentCheckedIn);
  const currentSearch = useApplicationsStore((s) => s.currentSearch);
  const currentSortBy = useApplicationsStore((s) => s.currentSortBy);
  const stats = useApplicationsStore((s) => s.stats);
  const statsLoading = useApplicationsStore((s) => s.statsLoading);
  const fetchApplications = useApplicationsStore((s) => s.fetchApplications);
  const fetchStats = useApplicationsStore((s) => s.fetchStats);
  const fetchPointsConfig = usePointsConfigStore((s) => s.fetchPointsConfig);
  const redact = useRedactApplicants();
  const timeline = useApplicationTimeline();

  const currentView = attendanceViewOf(
    currentStatus,
    currentRSVPStatus,
    currentCheckedIn,
  );

  // ?view=no_show (linked from the Forms overview) seeds the first fetch only.
  const [searchParams, setSearchParams] = useSearchParams();
  const isSuperAdmin = useUserStore((s) => s.user?.role === "super_admin");
  const [linkedView] = useState(() => {
    const view = searchParams.get("view");
    return isAttendanceView(view) ? view : null;
  });

  // Opens on the event view. The store outlives the page, so a status tab
  // picked earlier reopens in status mode.
  const [filterMode, setFilterMode] = useState<FilterMode>(() =>
    linkedView || currentView || currentStatus === null ? "event" : "status",
  );
  const eventTimeline = useEventTimeline();
  // Super admins get the review tools in place of the status table.
  const reviewing = isSuperAdmin && filterMode === "status";
  // Super admins can give up the spots of hackers who never RSVP'd.
  const forfeiting = isSuperAdmin && filterMode === "event";
  const [checkedIds, setCheckedIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const handleCheckedChange = useCallback((ids: string[], checked: boolean) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }, []);
  // Grades the table's current filters in its order, starting at appId.
  const navigate = useNavigate();
  const startGrading = useCallback(
    (appId: string) => {
      const params = new URLSearchParams();
      params.set("status", currentStatus ?? "all");
      if (currentRSVPStatus) params.set("rsvp_status", currentRSVPStatus);
      if (currentCheckedIn !== null) {
        params.set("checked_in", String(currentCheckedIn));
      }
      params.set("sort_by", currentSortBy ?? "created_at");
      if (currentSearch) params.set("search", currentSearch);
      params.set("app", appId);
      navigate(`/admin/applicants/reviews/grade?${params.toString()}`);
    },
    [
      currentStatus,
      currentRSVPStatus,
      currentCheckedIn,
      currentSortBy,
      currentSearch,
      navigate,
    ],
  );
  const handleForfeited = useCallback(() => {
    setCheckedIds(new Set());
    fetchApplications();
    fetchStats();
  }, [fetchApplications, fetchStats]);

  const [searchInput, setSearchInput] = useState(currentSearch);
  const [selectedApplicationId, setSelectedApplicationId] = useState<
    string | null
  >(null);
  const {
    detail: applicationDetail,
    loading: detailLoading,
    clear: clearDetail,
  } = useApplicationDetail(selectedApplicationId);

  useEffect(() => {
    const controller = new AbortController();
    fetchApplications(
      linkedView ? ATTENDANCE_VIEW_FILTERS[linkedView] : undefined,
      controller.signal,
    );
    fetchStats(controller.signal);
    fetchPointsConfig(controller.signal);
    return () => controller.abort();
  }, [fetchApplications, fetchStats, fetchPointsConfig, linkedView]);

  // Drop the param once read so the URL does not outlive the next tab click.
  useEffect(() => {
    if (!searchParams.has("view")) return;
    setSearchParams(
      (prev) => {
        prev.delete("view");
        return prev;
      },
      { replace: true },
    );
  }, [searchParams, setSearchParams]);

  useDebouncedChange(searchInput, 500, (search) =>
    fetchApplications({ search: search.length >= 2 ? search : "" }),
  );

  const handleClosePanel = useCallback(() => {
    setSelectedApplicationId(null);
    clearDetail();
  }, [clearDetail]);

  const adjacent = useAdjacentSelection(
    applications,
    selectedApplicationId,
    setSelectedApplicationId,
  );

  // Each mode owns the filters it shows, so neither row can leave a hidden
  // filter behind: status tabs clear the attendance filters, and attendance
  // views set status themselves.
  const handleStatusFilter = useCallback(
    (status: ApplicationStatus | null) => {
      fetchApplications({ status, rsvp_status: null, checked_in: null });
    },
    [fetchApplications],
  );

  const handleViewChange = useCallback(
    (view: AttendanceView | null) => {
      setCheckedIds(new Set());
      fetchApplications(
        view
          ? ATTENDANCE_VIEW_FILTERS[view]
          : { status: null, rsvp_status: null, checked_in: null },
      );
    },
    [fetchApplications],
  );

  // Switching modes starts the new row from All.
  const handleModeChange = useCallback(
    (mode: FilterMode) => {
      setFilterMode(mode);
      setCheckedIds(new Set());
      fetchApplications({ status: null, rsvp_status: null, checked_in: null });
    },
    [fetchApplications],
  );

  const handleNextPage = useCallback(() => {
    if (nextCursor) {
      fetchApplications({ cursor: nextCursor });
    }
  }, [nextCursor, fetchApplications]);

  const handlePrevPage = useCallback(() => {
    if (prevCursor) {
      fetchApplications({ cursor: prevCursor, direction: "backward" });
    }
  }, [prevCursor, fetchApplications]);

  const isInitialLoad =
    statsLoading && loading && applications.length === 0 && !searchInput;

  return (
    <div className="flex flex-col gap-3 h-full min-h-0">
      <div className="shrink-0">
        <ApplicationsOverview
          mode={filterMode}
          eventTimeline={eventTimeline}
          stats={stats}
          statsLoading={statsLoading}
          points={timeline.points}
          timeZone={timeline.timeZone}
          loading={timeline.loading}
          error={timeline.error}
        />
      </div>

      {/* @container: the filter tabs fold into a dropdown when this row
          is narrow (see FilterTabs). The toggle sits outside the swapped
          controls, so it stays mounted and its pill slides between modes. */}
      <div className="@container shrink-0 flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-3">
          {/* Filters stay live while the table reloads: only the table
              shows loading, and the store drops superseded responses. */}
          <FilterModeToggle mode={filterMode} onModeChange={handleModeChange} />
          <div className="h-5 w-px bg-border shrink-0" />
        </div>
        {reviewing ? (
          <ReviewFilterControls />
        ) : (
          <>
            {isInitialLoad ? (
              <div className="flex gap-2">
                {[...Array(4)].map((_, i) => (
                  <Skeleton key={i} className="h-8 w-20 rounded-md" />
                ))}
              </div>
            ) : filterMode === "status" ? (
              <StatusFilterTabs
                stats={stats}
                currentStatus={currentStatus}
                onStatusChange={handleStatusFilter}
              />
            ) : (
              <AttendanceFilterTabs
                stats={stats}
                currentView={currentView}
                onViewChange={handleViewChange}
              />
            )}
            {!redact && (
              <div className="flex items-center gap-3">
                <div className="h-5 w-px bg-border shrink-0" />
                <SearchBar value={searchInput} onChange={setSearchInput} />
              </div>
            )}
            <div className="ml-auto flex">
              <PaginationControls
                prevCursor={prevCursor}
                nextCursor={nextCursor}
                loading={loading}
                onPrevPage={handlePrevPage}
                onNextPage={handleNextPage}
              />
            </div>
          </>
        )}
      </div>

      {/* Keyed by mode so the incoming table fades in. */}
      <div
        key={reviewing ? "reviews" : "applicants"}
        className="flex flex-1 min-h-0 animate-in fade-in duration-300 motion-reduce:animate-none"
      >
        {reviewing ? (
          <Suspense fallback={<PageLoader />}>
            <div className="w-full">
              <ReviewsPanel />
            </div>
          </Suspense>
        ) : (
          <Card className="@container/table overflow-hidden flex flex-col w-full">
            {/* @container/table: the summary line only fits a wide card. */}
            {/* The give-up button keeps the header up on a narrow card. */}
            <CardHeader
              className={cn(
                "shrink-0",
                !forfeiting && "hidden @3xl/table:grid",
              )}
            >
              <div className="flex items-center justify-between">
                <CardDescription className="font-light hidden items-center gap-1.5 @3xl/table:flex">
                  <span>{applications.length} application(s) on this page</span>
                  {/* An attendance view implies its status, so it stands alone. */}
                  {currentView ? (
                    <>
                      <span>filtered by</span>
                      <Badge variant="secondary">
                        {ATTENDANCE_VIEW_LABELS[currentView]}
                      </Badge>
                    </>
                  ) : (
                    currentStatus && (
                      <>
                        <span>filtered by</span>
                        <Badge className={getStatusColor(currentStatus)}>
                          {currentStatus}
                        </Badge>
                      </>
                    )
                  )}
                  {currentSearch && <span>matching "{currentSearch}"</span>}
                </CardDescription>
                {forfeiting && (
                  // Same offsets as the review card's header buttons.
                  <div className="-my-1.5 -mr-3.5 ml-auto flex items-center gap-2">
                    <ForfeitSpotsButton
                      applicationIds={[...checkedIds]}
                      onForfeited={handleForfeited}
                    />
                  </div>
                )}
              </div>
            </CardHeader>
            <hr
              className={cn(
                "border-border -mb-2",
                !forfeiting && "hidden @3xl/table:block",
              )}
            />
            <CardContent className="p-0 flex-1 overflow-auto">
              <ApplicationsTable
                applications={applications}
                loading={loading}
                selectedId={selectedApplicationId}
                onSelectApplication={setSelectedApplicationId}
                checkedIds={forfeiting ? checkedIds : null}
                onCheckedChange={handleCheckedChange}
                onGrade={isSuperAdmin ? startGrading : undefined}
              />
            </CardContent>
          </Card>
        )}
      </div>

      <ApplicationDetailPanel
        application={applicationDetail}
        loading={detailLoading}
        open={!!selectedApplicationId}
        onClose={handleClosePanel}
        {...adjacent}
        onGrade={
          isSuperAdmin && selectedApplicationId
            ? () => startGrading(selectedApplicationId)
            : undefined
        }
      />
    </div>
  );
}
