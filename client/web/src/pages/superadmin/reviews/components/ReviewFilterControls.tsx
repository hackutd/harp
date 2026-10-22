import { useCallback, useState } from "react";

import { PaginationControls } from "@/components/PaginationControls";
import { SearchBar } from "@/pages/admin/_shared";
import type { ApplicationStatus } from "@/pages/admin/applicants/types";
import { useDebouncedChange } from "@/shared/hooks";

import { useReviewApplicationsStore } from "../store";
import { ReviewStatusTabs } from "./ReviewStatusTabs";

/**
 * Status tabs, search and paging for the review table. They render as
 * siblings in the Applicants page's filter row, so its mode toggle stays
 * mounted (and its pill slides) when a super admin switches modes.
 */
export function ReviewFilterControls() {
  const tableLoading = useReviewApplicationsStore((s) => s.loading);
  const nextCursor = useReviewApplicationsStore((s) => s.nextCursor);
  const prevCursor = useReviewApplicationsStore((s) => s.prevCursor);
  const currentStatus = useReviewApplicationsStore((s) => s.currentStatus);
  const currentSearch = useReviewApplicationsStore((s) => s.currentSearch);
  const stats = useReviewApplicationsStore((s) => s.stats);
  const fetchApplications = useReviewApplicationsStore(
    (s) => s.fetchApplications,
  );

  const [searchInput, setSearchInput] = useState(currentSearch);

  useDebouncedChange(searchInput, 500, (search) =>
    fetchApplications({ search: search.length >= 2 ? search : "" }),
  );

  const handleStatusFilter = useCallback(
    (status: ApplicationStatus | null) => {
      fetchApplications({ status });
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

  return (
    <>
      <ReviewStatusTabs
        stats={stats}
        currentStatus={currentStatus}
        onStatusChange={handleStatusFilter}
      />
      <div className="flex items-center gap-3">
        <div className="h-5 w-px bg-border shrink-0" />
        <SearchBar value={searchInput} onChange={setSearchInput} />
      </div>
      <div className="ml-auto flex">
        <PaginationControls
          prevCursor={prevCursor}
          nextCursor={nextCursor}
          loading={tableLoading}
          onPrevPage={handlePrevPage}
          onNextPage={handleNextPage}
        />
      </div>
    </>
  );
}
