import { IconExternalLink } from "@tabler/icons-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/shared/lib/utils";
import type { ApiResponse } from "@/types";

interface ResumeInlinePreviewProps {
  applicationId: string;
  /**
   * Fetches a fresh signed URL for the application. Pass a stable function
   * (a module-level API call), since a new identity refetches.
   */
  loadUrl: (
    applicationId: string,
  ) => Promise<ApiResponse<{ download_url: string }>>;
  className?: string;
}

/**
 * The resume embedded in the page rather than behind a button, for grading
 * views where it is read for every applicant. Fetches a signed URL when the
 * applicant changes and renders the PDF in a tall frame, with an
 * open-in-new-tab fallback for browsers that won't embed PDFs.
 */
export function ResumeInlinePreview({
  applicationId,
  loadUrl,
  className,
}: ResumeInlinePreviewProps) {
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setUrl(null);
      setError(null);
      const res = await loadUrl(applicationId);
      if (cancelled) return;
      if (res.status === 200 && res.data?.download_url) {
        setUrl(res.data.download_url);
      } else {
        setError(res.error || "Couldn't load the resume. Please try again.");
      }
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [applicationId, loadUrl, attempt]);

  return (
    <div className={cn("space-y-2", className)}>
      <div className="flex items-center justify-between gap-3">
        <h4 className="text-sm font-semibold">Resume</h4>
        {url && (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
          >
            <IconExternalLink className="size-3.5" />
            Open in new tab
          </a>
        )}
      </div>
      {/* Taller than the viewport, so a one-page resume shows whole and the
          panel scrolls rather than the frame. */}
      <div className="h-[110vh] min-h-160 overflow-hidden rounded-lg border bg-muted/40">
        {loading ? (
          <div className="h-full space-y-3 p-6">
            <Skeleton className="h-6 w-1/2" />
            {[...Array(6)].map((_, i) => (
              <Skeleton key={i} className="h-4 w-full" />
            ))}
            <Skeleton className="h-40 w-full rounded-lg" />
          </div>
        ) : error ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
            <p className="text-sm text-destructive">{error}</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setAttempt((n) => n + 1)}
            >
              Retry
            </Button>
          </div>
        ) : url ? (
          <iframe src={url} title="Resume" className="h-full w-full" />
        ) : null}
      </div>
    </div>
  );
}
