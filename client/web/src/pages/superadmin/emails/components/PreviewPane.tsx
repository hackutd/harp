import {
  IconAlertTriangle,
  IconDeviceDesktop,
  IconDeviceMobile,
} from "@tabler/icons-react";
import { type ReactNode, useState } from "react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/shared/lib/utils";

import type { EmailPreview } from "../types";

type Width = "desktop" | "mobile";

// The portal sidebar's selected-item fill (surface-2 in both themes).
const SELECTED_BG = "data-[state=on]:bg-surface-2";

interface PreviewPaneProps {
  preview: EmailPreview | null;
  error: string | null;
  /** Controls shown before the width toggle, such as attachments. */
  actions?: ReactNode;
}

export function PreviewPane({ preview, error, actions }: PreviewPaneProps) {
  const [width, setWidth] = useState<Width>("desktop");
  const problem = error ?? preview?.problem;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 truncate text-sm" title={preview?.subject}>
          <span className="text-muted-foreground">Subject: </span>
          {preview?.subject || "—"}
        </p>
        <div className="flex flex-wrap items-center justify-end gap-3">
          {actions}
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            value={width}
            onValueChange={(v) => v && setWidth(v as Width)}
            aria-label="Preview width"
          >
            <ToggleGroupItem
              value="desktop"
              aria-label="Desktop width"
              className={SELECTED_BG}
            >
              <IconDeviceDesktop className="size-4" />
            </ToggleGroupItem>
            <ToggleGroupItem
              value="mobile"
              aria-label="Phone width"
              className={SELECTED_BG}
            >
              <IconDeviceMobile className="size-4" />
            </ToggleGroupItem>
          </ToggleGroup>
        </div>
      </div>

      {problem && (
        <Alert variant="destructive">
          <IconAlertTriangle />
          <AlertDescription className="font-mono text-xs break-words">
            {problem}
          </AlertDescription>
        </Alert>
      )}

      <div className="min-h-0 flex-1 overflow-auto rounded-md border bg-muted/40">
        {preview?.html ? (
          <iframe
            // An empty sandbox runs no scripts and gives the email no access
            // to the portal's cookies or DOM.
            sandbox=""
            title="Email preview"
            srcDoc={preview.html}
            className={cn(
              "mx-auto block h-full min-h-[480px] bg-white transition-[width]",
              width === "desktop" ? "w-full" : "w-[375px]",
            )}
          />
        ) : (
          !problem && <Skeleton className="h-full min-h-[480px] w-full" />
        )}
      </div>
    </div>
  );
}
