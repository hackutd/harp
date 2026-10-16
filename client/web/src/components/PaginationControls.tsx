import { IconChevronLeft, IconChevronRight } from "@tabler/icons-react";
import { memo } from "react";

import { Button } from "@/components/ui/button";

interface PaginationControlsProps {
  prevCursor: string | null;
  nextCursor: string | null;
  loading: boolean;
  onPrevPage: () => void;
  onNextPage: () => void;
}

// Phones: bare chevrons, no outline or label.
const PHONE_CLASS =
  "max-md:size-9 max-md:border-0 max-md:bg-transparent max-md:px-0 max-md:shadow-none";

export const PaginationControls = memo(function PaginationControls({
  prevCursor,
  nextCursor,
  loading,
  onPrevPage,
  onNextPage,
}: PaginationControlsProps) {
  return (
    // Phones: the chevrons sit together, pulled toward the edge so the
    // icons (not their tap areas) line up with the content.
    <div className="flex items-center gap-2 max-md:-mr-2.5 max-md:gap-0">
      <Button
        variant="outline"
        size="sm"
        onClick={onPrevPage}
        disabled={!prevCursor || loading}
        aria-label="Previous page"
        className={PHONE_CLASS}
      >
        <IconChevronLeft className="h-4 w-4 md:mr-1" />
        <span className="max-md:hidden">Prev</span>
      </Button>
      <Button
        variant="outline"
        size="sm"
        onClick={onNextPage}
        disabled={!nextCursor || loading}
        aria-label="Next page"
        className={PHONE_CLASS}
      >
        <span className="max-md:hidden">Next</span>
        <IconChevronRight className="h-4 w-4 md:ml-1" />
      </Button>
    </div>
  );
});
