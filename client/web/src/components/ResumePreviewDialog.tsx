import { IconExternalLink } from "@tabler/icons-react";
import { type ReactNode, useState } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/shared/lib/utils";
import type { ApiResponse } from "@/types";

// Hacker pages use the night-sky tokens; admin pages the shadcn ones.
const TONES = {
  admin: {
    title: "",
    link: "text-muted-foreground hover:text-foreground",
    frame: "bg-muted/40",
    error: "text-destructive",
  },
  hacker: {
    title: "font-normal",
    link: "font-light text-ink/65 hover:text-ink",
    frame: "border-ink/10 bg-surface",
    error: "font-light text-red-400",
  },
};

interface ResumePreviewDialogProps {
  /** Element that opens the preview when clicked. */
  trigger: ReactNode;
  /** Fetches a fresh signed URL; called every time the dialog opens. */
  loadUrl: () => Promise<ApiResponse<{ download_url: string }>>;
  tone?: keyof typeof TONES;
}

/**
 * Quick-view for a resume. Fetches a fresh signed URL each time it opens and
 * renders the PDF inline, with an open-in-new-tab fallback for browsers that
 * won't embed PDFs.
 */
export function ResumePreviewDialog({
  trigger,
  loadUrl,
  tone = "admin",
}: ResumePreviewDialogProps) {
  const styles = TONES[tone];
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleOpenChange = async (next: boolean) => {
    setOpen(next);
    if (!next) {
      setUrl(null);
      setError(null);
      return;
    }

    setLoading(true);
    setError(null);
    const res = await loadUrl();
    if (res.status === 200 && res.data?.download_url) {
      setUrl(res.data.download_url);
    } else {
      setError(res.error || "Couldn't load the resume. Please try again.");
    }
    setLoading(false);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="flex h-[92vh] w-full flex-col gap-3 p-4 sm:max-w-6xl sm:p-6">
        <DialogHeader className="flex-row items-center justify-between space-y-0">
          <div className="space-y-1 text-left">
            <DialogTitle className={cn("text-base", styles.title)}>
              Resume
            </DialogTitle>
            <DialogDescription className="sr-only">
              A preview of the resume on file.
            </DialogDescription>
          </div>
          {url && (
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(
                "mr-8 inline-flex items-center gap-1.5 text-xs transition-colors",
                styles.link,
              )}
            >
              <IconExternalLink
                className="size-3.5"
                strokeWidth={tone === "hacker" ? 1.5 : undefined}
              />
              Open in new tab
            </a>
          )}
        </DialogHeader>

        <div
          className={cn(
            "min-h-0 flex-1 overflow-hidden rounded-lg border",
            styles.frame,
          )}
        >
          {loading && (
            <div className="h-full space-y-3 p-6">
              <Skeleton className="h-6 w-1/2" />
              {[...Array(6)].map((_, i) => (
                <Skeleton key={i} className="h-4 w-full" />
              ))}
              <Skeleton className="h-40 w-full rounded-lg" />
            </div>
          )}
          {!loading && error && (
            <div className="flex h-full items-center justify-center px-6 text-center">
              <p className={cn("text-sm", styles.error)}>{error}</p>
            </div>
          )}
          {!loading && !error && url && (
            <iframe
              src={url}
              title="Resume preview"
              className="h-full w-full"
            />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
