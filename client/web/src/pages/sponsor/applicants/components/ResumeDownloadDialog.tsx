import {
  IconCheck,
  IconDownload,
  IconFileZip,
  IconLoader2,
} from "@tabler/icons-react";
import { memo, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { checkDownload, errorAlert } from "@/shared/lib/api";
import { cn } from "@/shared/lib/utils";

import { sponsorDownloadURL } from "../api";
import {
  loadDownloadedParts,
  resumeParts,
  saveDownloadedParts,
} from "../resumeParts";

interface ResumeDownloadDialogProps {
  /** The list query (or selection) the zips cover, without a part. */
  params: URLSearchParams;
  /** Resumes in that query; null when unknown, which is then one part. */
  resumeCount: number | null;
  partSize: number;
  selectionCount: number;
  tooltip: string;
}

/**
 * The Download resumes button and its dialog: the matching resumes split
 * into zips of `partSize`, each with its own download link, and a tally of
 * which parts this browser already fetched.
 */
export const ResumeDownloadDialog = memo(function ResumeDownloadDialog({
  params,
  resumeCount,
  partSize,
  selectionCount,
  tooltip,
}: ResumeDownloadDialogProps) {
  const queryKey = params.toString();
  const parts =
    resumeCount === null
      ? resumeParts(Math.min(selectionCount, partSize), partSize)
      : resumeParts(resumeCount, partSize);
  // The parent keys this dialog by the query, so a new pool starts afresh.
  const [downloaded, setDownloaded] = useState(() =>
    loadDownloadedParts(queryKey),
  );

  const update = (next: Set<number>) => {
    setDownloaded(next);
    saveDownloadedParts(queryKey, next);
  };
  const markDownloaded = (part: number) =>
    update(new Set(downloaded).add(part));
  const reset = () => update(new Set());

  const [checking, setChecking] = useState<number | null>(null);
  const download = async (part: number) => {
    const url = sponsorDownloadURL("resumes.zip", params, part);
    setChecking(part);
    const res = await checkDownload(url);
    setChecking(null);
    if (res.error) {
      errorAlert(res);
      return;
    }
    // The browser streams the zip itself, so a large part never sits in
    // this page's memory.
    const link = document.createElement("a");
    link.href = url;
    link.download = "";
    link.click();
    markDownloaded(part);
  };

  const doneCount = parts.filter((p) => downloaded.has(p.number)).length;
  const nextPart = parts.find((p) => !downloaded.has(p.number));
  const label =
    selectionCount > 0
      ? `Download ${selectionCount} resumes`
      : "Download resumes";

  return (
    <Dialog>
      <Tooltip>
        <TooltipTrigger asChild>
          <DialogTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              className="font-normal"
              disabled={parts.length === 0}
              data-tour="resumes"
            >
              <IconFileZip className="size-4" />
              {label}
            </Button>
          </DialogTrigger>
        </TooltipTrigger>
        <TooltipContent>
          {parts.length === 0 ? "No resumes to download" : tooltip}
        </TooltipContent>
      </Tooltip>
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Download resumes</DialogTitle>
          <DialogDescription>
            {resumeCount === null
              ? `The resumes of your ${selectionCount} selected applicants, as one zip.`
              : parts.length === 1
                ? `${resumeCount} ${resumeCount === 1 ? "resume" : "resumes"}, as one zip.`
                : `${resumeCount} resumes, split into ${parts.length} zips of up to ${partSize}. Download them one at a time; the ones you have are ticked off.`}
          </DialogDescription>
        </DialogHeader>

        {parts.length > 1 && (
          <div className="flex items-center gap-3 text-sm">
            <Progress
              value={(doneCount / parts.length) * 100}
              aria-label="Parts downloaded"
            />
            <span className="shrink-0 tabular-nums text-muted-foreground">
              {doneCount} of {parts.length} downloaded
            </span>
          </div>
        )}

        <ul className="-mx-6 min-h-0 flex-1 divide-y overflow-y-auto border-y">
          {parts.map((part) => {
            const done = downloaded.has(part.number);
            const isNext = part.number === nextPart?.number;
            return (
              <li
                key={part.number}
                className={cn(
                  "flex items-center gap-3 px-6 py-2.5",
                  done && "text-muted-foreground",
                )}
              >
                <span
                  className={cn(
                    "flex size-6 shrink-0 items-center justify-center rounded-full border text-xs tabular-nums",
                    done && "border-primary bg-primary text-primary-foreground",
                  )}
                  aria-hidden
                >
                  {done ? <IconCheck className="size-3.5" /> : part.number}
                </span>
                <div className="min-w-0 flex-1 text-sm">
                  <div>Part {part.number}</div>
                  <div className="text-xs text-muted-foreground">
                    {resumeCount === null
                      ? "Your selection"
                      : part.first === part.last
                        ? `Resume ${part.first}`
                        : `Resumes ${part.first} to ${part.last}`}
                  </div>
                </div>
                <Button
                  size="sm"
                  variant={isNext ? "default" : "outline"}
                  className="font-normal"
                  disabled={checking !== null}
                  onClick={() => download(part.number)}
                >
                  {checking === part.number ? (
                    <IconLoader2 className="size-4 animate-spin" />
                  ) : (
                    <IconDownload className="size-4" />
                  )}
                  {done ? "Download again" : "Download"}
                </Button>
              </li>
            );
          })}
        </ul>

        {parts.length > 1 && (
          <DialogFooter className="sm:justify-between">
            <Button
              variant="ghost"
              size="sm"
              disabled={doneCount === 0}
              onClick={reset}
            >
              Reset tally
            </Button>
            <span className="self-center text-sm text-muted-foreground">
              {nextPart
                ? `${parts.length - doneCount} ${parts.length - doneCount === 1 ? "part" : "parts"} left`
                : "All parts downloaded"}
            </span>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
});
