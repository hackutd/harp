import {
  IconClipboardText,
  IconDownload,
  IconLoader2,
  IconRestore,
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
import { Label } from "@/components/ui/label";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { FilterTabs, parseDeadline, SearchBar } from "@/pages/admin/_shared";
import {
  useAdjacentSelection,
  useDebouncedChange,
  useIsMobile,
} from "@/shared/hooks";
import { downloadFile, errorAlert } from "@/shared/lib/api";
import type { ApplicationSchemaField } from "@/types";

import { sponsorDownloadURL } from "./api";
import { FieldFiltersDialog } from "./components/FieldFiltersDialog";
import { ResumeDownloadDialog } from "./components/ResumeDownloadDialog";
import { SponsorApplicantDetailPanel } from "./components/SponsorApplicantDetailPanel";
import { SponsorApplicantsTable } from "./components/SponsorApplicantsTable";
import { SponsorStatsCard } from "./components/SponsorStatsCard";
import {
  buildSponsorParams,
  defaultQuery,
  describeFilters,
  EMPTY_QUERY,
  isDefaultQuery,
  selectionParams,
} from "./filters";
import { useSponsorApplicantDetail } from "./hooks/useSponsorApplicantDetail";
import { useSponsorApplicantsStore } from "./store";
import type { FieldFilter } from "./types";

// One shared empty list, so memos keyed on the fields hold before the config loads.
const NO_FIELDS: ApplicationSchemaField[] = [];

// Summary badges that echo the colours they carry elsewhere.
const FILTER_BADGE_VARIANTS: Record<string, "green" | "purple"> = {
  Accepted: "green",
  Priority: "purple",
};

// Viewed, starred and booth visitors share one control: "starred" and
// "booth" are their own choices rather than viewed states, so picking one
// clears the others.
const VIEWED_OPTIONS = [
  { value: "any", label: "All" },
  { value: "false", label: "Not viewed" },
  { value: "true", label: "Viewed" },
  { value: "starred", label: "Starred" },
  { value: "booth", label: "Booth visitors" },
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

  const isMobile = useIsMobile();
  const fields = config?.fields ?? NO_FIELDS;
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
    // The overview only shows on Applicants; Starred is a slice of it.
    if (!starredOnly) fetchStats(controller.signal);
    if (isMobile) {
      // Phones have no filters, so the search covers every applicant.
      fetchConfig(controller.signal);
      fetchApplicants(
        {
          ...EMPTY_QUERY,
          starred: starredOnly,
          search: useSponsorApplicantsStore.getState().query.search,
        },
        undefined,
        controller.signal,
      );
    } else if (useSponsorApplicantsStore.getState().config) {
      fetchConfig(controller.signal);
      fetchApplicants({ starred: starredOnly }, undefined, controller.signal);
    } else {
      // First visit: the defaults wait on the config (see defaultQuery).
      fetchConfig(controller.signal).then(() => {
        if (controller.signal.aborted) return;
        fetchApplicants(
          defaultQuery(
            useSponsorApplicantsStore.getState().config,
            starredOnly,
          ),
          undefined,
          controller.signal,
        );
      });
    }
    return () => controller.abort();
  }, [fetchConfig, fetchStats, fetchApplicants, starredOnly, isMobile]);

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

  const defaults = useMemo(
    () => defaultQuery(config, starredOnly),
    [config, starredOnly],
  );

  const handleResetFilters = useCallback(() => {
    setSearchInput("");
    fetchApplicants(defaults);
  }, [fetchApplicants, defaults]);

  const handleClearFieldFilters = useCallback(
    () =>
      fetchApplicants({
        filters: {},
        status: null,
        priority: false,
        checkedIn: null,
      }),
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
  const [filterLabels, dialogFilterLabels] = useMemo(
    () => [
      describeFilters(query, fields, starredOnly),
      // Only what the Filters dialog holds, so the list matches its count.
      describeFilters(
        {
          ...query,
          interest: false,
          starred: starredOnly,
          viewed: null,
          booth: false,
        },
        fields,
        starredOnly,
      ),
    ],
    [query, fields, starredOnly],
  );
  const hasFilters =
    activeFilters.length > 0 ||
    query.checkedIn !== null ||
    query.viewed !== null ||
    query.booth ||
    query.priority ||
    query.interest ||
    query.status !== null ||
    (query.starred && !starredOnly) ||
    query.search.length > 0;
  // Downloads cover every match, not just this page, or exactly the ticked
  // rows when there are any.
  const selectionCount = checkedIds.size;
  const downloadParams =
    selectionCount > 0
      ? selectionParams(checkedIds)
      : buildSponsorParams(query);
  const [exporting, setExporting] = useState(false);
  const handleExport = async () => {
    setExporting(true);
    const res = await downloadFile(
      sponsorDownloadURL("export.csv", downloadParams),
      "applicants.csv",
    );
    setExporting(false);
    if (res.error) errorAlert(res);
  };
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

  // On phones the list ignores every filter (see the first fetch), so
  // only the search shows, in the table card beside the paging.
  const searchBar = (
    <SearchBar
      value={searchInput}
      onChange={setSearchInput}
      placeholder="Search name, major, skills..."
    />
  );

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
      <div className="@container shrink-0 flex flex-wrap items-center gap-3 max-md:hidden">
        {/* data-tour: stops on the sponsor walkthrough (SpotlightTour). */}
        <div data-tour="filters" className="flex flex-wrap items-center gap-3">
          {/* Hidden until the organizers set a deadline and the interest
              question (before then it matches nobody), and from sponsors
              without on-site interviews. */}
          {priorityDeadline &&
            config?.interest_configured &&
            config.onsite_interviews && (
              <>
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="sponsor-interest"
                    checked={query.interest}
                    onCheckedChange={(checked) =>
                      fetchApplicants({ interest: checked === true })
                    }
                  />
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Label
                        htmlFor="sponsor-interest"
                        className="font-normal cursor-pointer"
                      >
                        On-site interviews interest
                      </Label>
                    </TooltipTrigger>
                    <TooltipContent>
                      Candidates who showed interest in on-site interviews
                    </TooltipContent>
                  </Tooltip>
                </div>
                <div className="h-5 w-px bg-border shrink-0" />
              </>
            )}
          {canUseTeam && (
            <>
              <FilterTabs
                aria-label="Viewed, starred and booth visitors"
                // The Starred tab already shows only stars, so the choice is
                // left out there.
                options={
                  starredOnly
                    ? VIEWED_OPTIONS.filter((o) => o.value !== "starred")
                    : VIEWED_OPTIONS
                }
                value={
                  query.booth
                    ? "booth"
                    : query.starred && !starredOnly
                      ? "starred"
                      : query.viewed === null
                        ? "any"
                        : String(query.viewed)
                }
                onValueChange={(value) => {
                  if (value === "booth") {
                    // Booth visitors are everyone who shared at the booth,
                    // so every other filter (and the search) is dropped.
                    setSearchInput("");
                    fetchApplicants({
                      ...EMPTY_QUERY,
                      starred: starredOnly,
                      booth: true,
                    });
                    return;
                  }
                  fetchApplicants(
                    value === "starred"
                      ? { starred: true, viewed: null, booth: false }
                      : {
                          starred: starredOnly,
                          viewed: value === "any" ? null : value === "true",
                          booth: false,
                        },
                  );
                }}
              />
              <div className="h-5 w-px bg-border shrink-0" />
            </>
          )}
          <FieldFiltersDialog
            fields={fields}
            filters={query.filters}
            status={query.status}
            onStatusChange={(status) => fetchApplicants({ status })}
            priority={priorityDeadline ? query.priority : null}
            onPriorityChange={(priority) => fetchApplicants({ priority })}
            checkedIn={query.checkedIn}
            onCheckedInChange={(checkedIn) => fetchApplicants({ checkedIn })}
            onFilterChange={handleFilterChange}
            onClearAll={handleClearFieldFilters}
            activeLabels={dialogFilterLabels}
          />
          {!isDefaultQuery(query, defaults) && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleResetFilters}
                  className="text-muted-foreground"
                >
                  <IconRestore />
                  Reset
                </Button>
              </TooltipTrigger>
              <TooltipContent>Reset to default</TooltipContent>
            </Tooltip>
          )}
          {searchBar}
        </div>
        {/* Exports and grading are desk work, so phones leave them out. */}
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
                variant="outline"
                size="sm"
                className="font-normal"
                data-tour="export"
                disabled={exporting}
                onClick={handleExport}
              >
                {exporting ? (
                  <IconLoader2 className="size-4 animate-spin" />
                ) : (
                  <IconDownload className="size-4" />
                )}
                {selectionCount > 0 ? `Export ${selectionCount}` : "Export CSV"}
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
        {/* Phones drop the card chrome so the table gets the whole width. */}
        <Card className="overflow-hidden flex flex-col w-full pt-3 max-md:border-0 max-md:rounded-none max-md:bg-transparent max-md:py-0">
          {/* pb-1 plus the card's gap matches its pt-3: 12px above and below. */}
          <CardHeader className="shrink-0 flex flex-wrap items-center gap-3 pb-1 max-md:px-0">
            {/* Phones skip the summary: they have no filters to describe. */}
            <CardDescription className="font-light hidden min-w-0 flex-1 flex-wrap items-center gap-1.5 md:flex">
              <span>
                {totalCount.toLocaleString()} {starredOnly ? "starred " : ""}
                applicant(s) · {applicants.length} on this page
              </span>
              {filterLabels.length > 0 && <span>filtered by</span>}
              {filterLabels.map((label) => (
                <Badge
                  key={label}
                  title={label}
                  variant={FILTER_BADGE_VARIANTS[label]}
                  className="max-w-64"
                >
                  <span className="truncate">{label}</span>
                </Badge>
              ))}
              {query.search && <span>matching "{query.search}"</span>}
            </CardDescription>
            <div className="md:hidden">{searchBar}</div>
            {/* Paging sits with the page summary it changes. */}
            <div className="ml-auto flex items-center gap-3 text-sm font-light text-muted-foreground">
              {config?.expires_at && (
                <span className="hidden md:inline">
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
