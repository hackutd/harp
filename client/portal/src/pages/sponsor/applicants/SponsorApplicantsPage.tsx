import {
  IconBolt,
  IconClipboardText,
  IconDownload,
  IconX,
} from "@tabler/icons-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";

import { PaginationControls } from "@/components/PaginationControls";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { FilterTabs, parseDeadline, SearchBar } from "@/pages/admin/_shared";
import { useAdjacentSelection, useDebouncedChange } from "@/shared/hooks";

import { sponsorDownloadURL } from "./api";
import { FieldFiltersDialog } from "./components/FieldFiltersDialog";
import { ResumeDownloadDialog } from "./components/ResumeDownloadDialog";
import { SponsorApplicantDetailPanel } from "./components/SponsorApplicantDetailPanel";
import { SponsorApplicantsTable } from "./components/SponsorApplicantsTable";
import { SponsorStatsCard } from "./components/SponsorStatsCard";
import { buildSponsorParams, EMPTY_QUERY, selectionParams } from "./filters";
import { useSponsorApplicantDetail } from "./hooks/useSponsorApplicantDetail";
import { useSponsorApplicantsStore } from "./store";
import type { FieldFilter } from "./types";

const CHECK_IN_OPTIONS = [
  { value: "any", label: "All" },
  { value: "true", label: "Checked in" },
  { value: "false", label: "Not checked in" },
];

// Viewed and starred share one control: "starred" is its own choice rather
// than a viewed state, so picking it clears the viewed narrowing.
const VIEWED_OPTIONS = [
  { value: "any", label: "All" },
  { value: "false", label: "Not viewed" },
  { value: "true", label: "Viewed" },
  { value: "starred", label: "Starred" },
];

interface SponsorApplicantsPageProps {
  /** The Starred tab: only applicants the sponsor's team starred. */
  starredOnly?: boolean;
}

export default function SponsorApplicantsPage({
  starredOnly = false,
}: SponsorApplicantsPageProps) {
  const navigate = useNavigate();
  const config = useSponsorApplicantsStore((s) => s.config);
  const stats = useSponsorApplicantsStore((s) => s.stats);
  const statsLoading = useSponsorApplicantsStore((s) => s.statsLoading);
  const applicants = useSponsorApplicantsStore((s) => s.applicants);
  const loading = useSponsorApplicantsStore((s) => s.loading);
  const nextCursor = useSponsorApplicantsStore((s) => s.nextCursor);
  const prevCursor = useSponsorApplicantsStore((s) => s.prevCursor);
  const totalCount = useSponsorApplicantsStore((s) => s.totalCount);
  const resumeCount = useSponsorApplicantsStore((s) => s.resumeCount);
  const query = useSponsorApplicantsStore((s) => s.query);
  const page = useSponsorApplicantsStore((s) => s.page);
  const fetchConfig = useSponsorApplicantsStore((s) => s.fetchConfig);
  const fetchStats = useSponsorApplicantsStore((s) => s.fetchStats);
  const fetchApplicants = useSponsorApplicantsStore((s) => s.fetchApplicants);
  const toggleStar = useSponsorApplicantsStore((s) => s.toggleStar);
  const toggleViewed = useSponsorApplicantsStore((s) => s.toggleViewed);

  const fields = config?.fields ?? [];
  const priorityDeadline = useMemo(
    () => parseDeadline(config?.priority_deadline),
    [config?.priority_deadline],
  );
  const [searchInput, setSearchInput] = useState(query.search);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const detail = useSponsorApplicantDetail(selectedId);
  const clearDetail = detail.clear;
  // Ticked rows for a bulk export; kept across pages, never saved.
  const [checkedIds, setCheckedIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  // A super admin previewing has no sponsor team to star or note for.
  const canUseTeam = !!config?.sponsor_id;

  useEffect(() => {
    const controller = new AbortController();
    fetchConfig(controller.signal);
    // The overview only shows on Applicants; Starred is a slice of it.
    if (!starredOnly) fetchStats(controller.signal);
    fetchApplicants({ starred: starredOnly }, undefined, controller.signal);
    return () => controller.abort();
  }, [fetchConfig, fetchStats, fetchApplicants, starredOnly]);

  useDebouncedChange(searchInput, 500, (search) => fetchApplicants({ search }));

  const handleFilterChange = useCallback(
    (fieldId: string, filter: FieldFilter | null) => {
      const filters = { ...useSponsorApplicantsStore.getState().query.filters };
      if (filter) filters[fieldId] = filter;
      else delete filters[fieldId];
      fetchApplicants({ filters });
    },
    [fetchApplicants],
  );

  const handleClearFilters = useCallback(() => {
    setSearchInput("");
    fetchApplicants({ ...EMPTY_QUERY, starred: starredOnly });
  }, [fetchApplicants, starredOnly]);

  const handleClearFieldFilters = useCallback(
    () => fetchApplicants({ filters: {} }),
    [fetchApplicants],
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

  const handleToggleStar = useCallback(
    (id: string, starred: boolean) => void toggleStar(id, starred),
    [toggleStar],
  );

  const handleToggleViewed = useCallback(
    (id: string, viewed: boolean) => void toggleViewed(id, viewed),
    [toggleViewed],
  );

  const handleClosePanel = useCallback(() => {
    setSelectedId(null);
    clearDetail();
  }, [clearDetail]);

  // Grades one applicant within the list as it stands: same filters, same
  // page, opened on them, with next/prev continuing down the list.
  const handleGrade = useCallback(
    (id: string) => {
      const params = buildSponsorParams(query, page);
      params.set("start", id);
      navigate(`/sponsor/grade?${params.toString()}`);
    },
    [navigate, query, page],
  );

  const adjacent = useAdjacentSelection(applicants, selectedId, setSelectedId);

  const activeFilters = Object.values(query.filters);
  const hasFilters =
    activeFilters.length > 0 ||
    query.checkedIn !== null ||
    query.viewed !== null ||
    query.priority ||
    (query.starred && !starredOnly) ||
    query.search.length > 0;
  // Downloads cover every match, not just this page, or exactly the ticked
  // rows when there are any.
  const selectionCount = checkedIds.size;
  const downloadParams =
    selectionCount > 0
      ? selectionParams(checkedIds)
      : buildSponsorParams(query);
  // Who the exports and Grade act on, for their tooltips: the ticked rows,
  // else every match of the filters (or of the Starred tab), with counts
  // that span every page.
  const scope =
    selectionCount > 0
      ? "selected"
      : hasFilters
        ? "filtered"
        : starredOnly
          ? "starred"
          : "";
  const actCount = selectionCount > 0 ? selectionCount : totalCount;
  const exportTip = [
    actCount,
    scope,
    actCount === 1 ? "applicant" : "applicants",
  ]
    .filter(Boolean)
    .join(" ");
  // A selection may span pages, so how many of them have resumes is unknown.
  const resumesTip =
    selectionCount > 0
      ? `Resumes of ${selectionCount} selected`
      : [resumeCount, scope, resumeCount === 1 ? "resume" : "resumes"]
          .filter(Boolean)
          .join(" ");
  const gradeTip = ["Review", actCount, scope || "applicants"].join(" ");
  const selectedApplicant = applicants.find((a) => a.id === selectedId);

  return (
    <div className="flex flex-col gap-3 h-full min-h-0">
      {config && !config.consent_configured && (
        <Alert className="shrink-0">
          <AlertDescription>
            No consent question is set for the sponsor portal yet, so no
            applicants are shown.
          </AlertDescription>
        </Alert>
      )}

      {!starredOnly && (
        <SponsorStatsCard
          stats={stats}
          loading={statsLoading}
          config={config}
        />
      )}

      {/* @container: the tabs fold into dropdowns when this row is narrow
          (see FilterTabs). */}
      <div className="@container shrink-0 flex flex-wrap items-center gap-3">
        {/* data-tour: stops on the sponsor walkthrough (SponsorTour). */}
        <div data-tour="filters" className="flex flex-wrap items-center gap-3">
          <FilterTabs
            aria-label="Check-in"
            options={CHECK_IN_OPTIONS}
            value={query.checkedIn === null ? "any" : String(query.checkedIn)}
            onValueChange={(value) =>
              fetchApplicants({
                checkedIn: value === "any" ? null : value === "true",
              })
            }
          />
          {canUseTeam && (
            <>
              <div className="h-5 w-px bg-border shrink-0" />
              <FilterTabs
                aria-label="Viewed and starred"
                // The Starred tab already shows only stars, so the choice is
                // left out there.
                options={
                  starredOnly
                    ? VIEWED_OPTIONS.filter((o) => o.value !== "starred")
                    : VIEWED_OPTIONS
                }
                value={
                  query.starred && !starredOnly
                    ? "starred"
                    : query.viewed === null
                      ? "any"
                      : String(query.viewed)
                }
                onValueChange={(value) =>
                  fetchApplicants(
                    value === "starred"
                      ? { starred: true, viewed: null }
                      : {
                          starred: starredOnly,
                          viewed: value === "any" ? null : value === "true",
                        },
                  )
                }
              />
            </>
          )}
          {/* Hidden until the organizers set a deadline: nobody is priority
              before then. */}
          {priorityDeadline && (
            <>
              <div className="h-5 w-px bg-border shrink-0" />
              <label className="flex h-8 cursor-pointer select-none items-center gap-2 rounded-md border border-input bg-background px-3 text-sm font-medium shadow-xs has-[[data-state=checked]]:border-primary/40 has-[[data-state=checked]]:bg-primary/5">
                <Checkbox
                  aria-label="Priority only"
                  checked={query.priority}
                  onCheckedChange={(checked) =>
                    fetchApplicants({ priority: checked === true })
                  }
                />
                <IconBolt className="size-4 text-muted-foreground" />
                Priority
              </label>
            </>
          )}
          <div className="h-5 w-px bg-border shrink-0" />
          <FieldFiltersDialog
            fields={fields}
            filters={query.filters}
            onFilterChange={handleFilterChange}
            onClearAll={handleClearFieldFilters}
          />
          <SearchBar
            value={searchInput}
            onChange={setSearchInput}
            placeholder="Search name, major, skills..."
          />
          {hasFilters && (
            <Button
              variant="ghost"
              size="sm"
              onClick={handleClearFilters}
              className="text-muted-foreground"
            >
              <IconX />
              Clear
            </Button>
          )}
        </div>
        <div className="ml-auto flex items-center gap-2">
          {selectionCount > 0 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setCheckedIds(new Set())}
            >
              Clear {selectionCount} selected
            </Button>
          )}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                asChild
                variant="outline"
                size="sm"
                className="font-normal"
              >
                <a
                  href={sponsorDownloadURL("export.csv", downloadParams)}
                  download
                  data-tour="export"
                >
                  <IconDownload className="size-4" />
                  {selectionCount > 0
                    ? `Export ${selectionCount}`
                    : "Export CSV"}
                </a>
              </Button>
            </TooltipTrigger>
            <TooltipContent>{exportTip}</TooltipContent>
          </Tooltip>
          {/* key: a new query is a new pool, so the parts no longer line up
              and the tally of downloaded ones starts over. */}
          <ResumeDownloadDialog
            key={downloadParams.toString()}
            params={downloadParams}
            // A selection is at most one part, so its unknown resume count
            // does not matter.
            resumeCount={selectionCount > 0 ? null : resumeCount}
            partSize={config?.zip_part_size ?? 200}
            selectionCount={selectionCount}
            tooltip={resumesTip}
          />
          {/* Steps through the same applicants the downloads cover: the
              ticked rows, or every match of the current filters. */}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                data-tour="grade"
                size="sm"
                className="font-normal"
                disabled={applicants.length === 0 && selectionCount === 0}
                onClick={() =>
                  navigate(`/sponsor/grade?${downloadParams.toString()}`)
                }
              >
                <IconClipboardText className="size-4" />
                {selectionCount > 0 ? `Grade ${selectionCount}` : "Grade"}
              </Button>
            </TooltipTrigger>
            <TooltipContent>{gradeTip}</TooltipContent>
          </Tooltip>
        </div>
      </div>

      <div className="flex flex-1 min-h-0">
        <Card className="overflow-hidden flex flex-col w-full">
          {/* pb-2 matches the card's top padding: 16px above and below. */}
          <CardHeader className="shrink-0 flex flex-wrap items-center gap-3 pb-2">
            <CardDescription className="font-light flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
              <span>
                {applicants.length} {starredOnly ? "starred " : ""}
                applicant(s) on this page
              </span>
              {activeFilters.length > 0 && <span>filtered by</span>}
              {activeFilters.map((filter) => (
                <Badge key={filter.field}>
                  {fields.find((f) => f.id === filter.field)?.label ??
                    filter.field}
                </Badge>
              ))}
              {query.search && <span>matching "{query.search}"</span>}
            </CardDescription>
            {/* Paging sits with the page summary it changes. */}
            <div className="ml-auto flex items-center gap-3 text-sm font-light text-muted-foreground">
              {config?.expires_at && (
                <span>
                  {config.sponsor_name} access until{" "}
                  {new Date(config.expires_at).toLocaleDateString()}
                </span>
              )}
              <PaginationControls
                prevCursor={prevCursor}
                nextCursor={nextCursor}
                loading={loading}
                onPrevPage={() =>
                  prevCursor &&
                  fetchApplicants(undefined, {
                    cursor: prevCursor,
                    direction: "backward",
                  })
                }
                onNextPage={() =>
                  nextCursor &&
                  fetchApplicants(undefined, { cursor: nextCursor })
                }
              />
            </div>
          </CardHeader>
          <hr className="border-border -mb-2" />
          <CardContent className="p-0 flex-1 overflow-auto">
            <SponsorApplicantsTable
              applicants={applicants}
              fields={fields}
              loading={loading}
              priorityDeadline={priorityDeadline}
              selectedId={selectedId}
              onSelectApplicant={setSelectedId}
              onGrade={handleGrade}
              checkedIds={checkedIds}
              onCheckedChange={handleCheckedChange}
              onToggleStar={canUseTeam ? handleToggleStar : null}
              onToggleViewed={canUseTeam ? handleToggleViewed : null}
              emptyMessage={
                starredOnly && !hasFilters
                  ? "No starred applicants yet. Star someone from Applicants to keep them here."
                  : undefined
              }
            />
          </CardContent>
        </Card>
      </div>

      <SponsorApplicantDetailPanel
        applicant={detail.detail}
        fields={fields}
        loading={detail.loading}
        priorityDeadline={priorityDeadline}
        error={detail.error}
        open={!!selectedId}
        onClose={handleClosePanel}
        starred={selectedApplicant?.starred ?? detail.detail?.starred ?? false}
        onToggleStar={
          canUseTeam && selectedId
            ? () =>
                handleToggleStar(
                  selectedId,
                  !(selectedApplicant?.starred ?? detail.detail?.starred),
                )
            : null
        }
        viewed={selectedApplicant?.viewed ?? detail.detail?.viewed ?? false}
        onToggleViewed={
          canUseTeam && selectedId
            ? () =>
                handleToggleViewed(
                  selectedId,
                  !(selectedApplicant?.viewed ?? detail.detail?.viewed),
                )
            : null
        }
        onGrade={() => selectedId && handleGrade(selectedId)}
        {...adjacent}
      />
    </div>
  );
}
