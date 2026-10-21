import { useEffect } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";

import { useEmailsStore } from "../store";
import type { EmailTemplateVersion } from "../types";

interface VersionsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onLoad: (version: EmailTemplateVersion) => void;
}

export function VersionsDialog({
  open,
  onOpenChange,
  onLoad,
}: VersionsDialogProps) {
  const versions = useEmailsStore((s) => s.versions);
  const fetchVersions = useEmailsStore((s) => s.fetchVersions);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    fetchVersions(controller.signal);
    return () => controller.abort();
  }, [open, fetchVersions]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>History</DialogTitle>
          <DialogDescription>
            Load a past version into the editor, then save to restore it.
          </DialogDescription>
        </DialogHeader>
        {versions === null ? (
          <Skeleton className="h-40 w-full" />
        ) : versions.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No saves yet. This email still uses its default.
          </p>
        ) : (
          <ul className="flex max-h-[60svh] flex-col divide-y overflow-y-auto">
            {versions.map((v, i) => (
              <li key={v.id} className="flex items-center gap-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{v.subject}</p>
                  <p className="text-xs text-muted-foreground">
                    {new Date(v.created_at).toLocaleString()}
                    {v.created_by_email && ` · ${v.created_by_email}`}
                    {i === 0 && " · Current"}
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    onLoad(v);
                    onOpenChange(false);
                  }}
                >
                  Load
                </Button>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
