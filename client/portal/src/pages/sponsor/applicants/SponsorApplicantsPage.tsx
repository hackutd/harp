import { IconDownload, IconFileZip } from "@tabler/icons-react";
import { useCallback, useEffect, useState } from "react";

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
import { FilterTabs, SearchBar } from "@/pages/admin/_shared";
import { useAdjacentSelection, useDebouncedChange } from "@/shared/hooks";

import { sponsorDownloadURL } from "./api";
import { FieldFilters } from "./components/FieldFilters";
import { SponsorApplicantDetailPanel } from "./components/SponsorApplicantDetailPanel";
import { SponsorApplicantsTable } from "./components/SponsorApplicantsTable";
import { buildSponsorParams, EMPTY_QUERY } from "./filters";
import { useSponsorApplicantDetail } from "./hooks/useSponsorApplicantDetail";
import { useSponsorApplicantsStore } from "./store";
import type { FieldFilter } from "./types";

const CHECK_IN_OPTIONS = [
  { value: "any", label: "All" },
  { value: "true", label: "Checked in" },
  { value: "false", label: "Not checked in" },
];

export default function SponsorApplicantsPage() {
  const config = useSponsorApplicantsStore((s) => s.config);
  const applicants = useSponsorApplicantsStore((s) => s.applicants);
  const loading = useSponsorApplicantsStore((s) => s.loading);
  const nextCursor = useSponsorApplicantsStore((s) => s.nextCursor);
  const prevCursor = useSponsorApplicantsStore((s) => s.prevCursor);
  const query = useSponsorApplicantsStore((s) => s.query);
  const fetchConfig = useSponsorApplicantsStore((s) => s.fetchConfig);
  const fetchApplicants = useSponsorApplicantsStore((s) => s.fetchApplicants);

  const fields = config?.fields ?? [];
  const [searchInput, setSearchInput] = useState(query.search);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const detail = useSponsorApplicantDetail(selectedId);
  const clearDetail = detail.clear;

  useEffect(() => {
    const controller = new AbortController();
    fetchConfig(controller.signal);
    fetchApplicants(undefined, undefined, controller.signal);
    return () => controller.abort();
  }, [fetchConfig, fetchApplicants]);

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
    fetchApplicants(EMPTY_QUERY);
  }, [fetchApplicants]);

  const handleClosePanel = useCallback(() => {
    setSelectedId(null);
    clearDetail();
  }, [clearDetail]);

  const adjacent = useAdjacentSelection(applicants, selectedId, setSelectedId);

  const activeFilters = Object.values(query.filters);
  const hasFilters =
    activeFilters.length > 0 ||
    query.checkedIn !== null ||
    query.search.length > 0;
  // Downloads cover every match, not just this page.
  const downloadParams = buildSponsorParams(query);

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

      {/* @container: the check-in tabs fold into a dropdown when this row is
          narrow (see FilterTabs). */}
      <div className="@container shrink-0 flex flex-wrap items-center gap-3">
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
        <div className="h-5 w-px bg-border shrink-0" />
        <SearchBar value={searchInput} onChange={setSearchInput} />
        <div className="h-5 w-px bg-border shrink-0" />
        <div className="flex flex-wrap items-center gap-2">
          <FieldFilters
            fields={fields}
            filters={query.filters}
            onFilterChange={handleFilterChange}
          />
          {hasFilters && (
            <Button variant="ghost" size="sm" onClick={handleClearFilters}>
              Clear filters
            </Button>
          )}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Button asChild variant="outline" size="sm">
            <a href={sponsorDownloadURL("export.csv", downloadParams)} download>
              <IconDownload className="size-4" />
              Export CSV
            </a>
          </Button>
          <Button asChild variant="outline" size="sm">
            <a
              href={sponsorDownloadURL("resumes.zip", downloadParams)}
              download
            >
              <IconFileZip className="size-4" />
              Download resumes
            </a>
          </Button>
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
              nextCursor && fetchApplicants(undefined, { cursor: nextCursor })
            }
          />
        </div>
      </div>

      <div className="flex flex-1 min-h-0">
        <Card className="overflow-hidden flex flex-col w-full">
          <CardHeader className="shrink-0">
            <CardDescription className="font-light flex flex-wrap items-center gap-1.5">
              <span>{applicants.length} applicant(s) on this page</span>
              {activeFilters.length > 0 && <span>filtered by</span>}
              {activeFilters.map((filter) => (
                <Badge key={filter.field} variant="secondary">
                  {fields.find((f) => f.id === filter.field)?.label ??
                    filter.field}
                </Badge>
              ))}
              {query.search && <span>matching "{query.search}"</span>}
              {config?.expires_at && (
                <span className="ml-auto">
                  {config.sponsor_name} access until{" "}
                  {new Date(config.expires_at).toLocaleDateString()}
                </span>
              )}
            </CardDescription>
          </CardHeader>
          <hr className="border-border -mb-2" />
          <CardContent className="p-0 flex-1 overflow-auto">
            <SponsorApplicantsTable
              applicants={applicants}
              fields={fields}
              loading={loading}
              selectedId={selectedId}
              onSelectApplicant={setSelectedId}
            />
          </CardContent>
        </Card>
      </div>

      <SponsorApplicantDetailPanel
        applicant={detail.detail}
        fields={fields}
        loading={detail.loading}
        error={detail.error}
        open={!!selectedId}
        onClose={handleClosePanel}
        {...adjacent}
      />
    </div>
  );
}
