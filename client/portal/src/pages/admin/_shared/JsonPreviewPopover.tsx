import { IconCode } from "@tabler/icons-react";
import { type ReactNode, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { getRequest } from "@/shared/lib/api";

interface JsonPreviewPopoverProps<T> {
  /** Resource segment shared by `/v1/admin/{path}` and `/v1/public/{path}`. */
  path: string;
  onLoad?: (data: T) => void;
  /** Shown beside the route once the response loaded; `close` dismisses the popover. */
  actions?: (close: () => void) => ReactNode;
  footer?: ReactNode;
}

// The public route needs an API key, so this previews its admin twin. Schedule
// and FAQ match exactly; public sponsors/tracks serve logo URLs, not logo_data.
export function JsonPreviewPopover<T>({
  path,
  onLoad,
  actions,
  footer,
}: JsonPreviewPopoverProps<T>) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [json, setJson] = useState("");
  const [truncated, setTruncated] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);

    const response = await getRequest<T>(`/admin/${path}`, path);

    if (response.status === 200 && response.data) {
      let didTruncate = false;
      // Base64 logos would bury the rest of the payload.
      const text = JSON.stringify(
        { data: response.data },
        (key, value: unknown) => {
          if (key !== "logo_data" || typeof value !== "string" || !value) {
            return value;
          }
          didTruncate = true;
          return `${value.slice(0, 40)}... (${Math.round((value.length * 3) / 4 / 1024)}KB)`;
        },
        2,
      );
      setJson(text);
      setTruncated(didTruncate);
      onLoad?.(response.data);
    } else {
      setJson("");
      setError(response.error ?? `Failed to fetch ${path}.`);
    }

    setLoading(false);
  };

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) void load();
  };

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <Button size="sm" variant="outline" className="cursor-pointer">
          <IconCode className="mr-1 size-4" />
          Preview API
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(90vw,640px)] p-3">
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">
              <code>GET /v1/public/{path}</code>
              {truncated && " — logo_data truncated"}
            </p>
            {!loading && !error && actions?.(() => setOpen(false))}
          </div>
          {loading ? (
            <p className="text-sm text-muted-foreground">
              Loading JSON response...
            </p>
          ) : error ? (
            <p className="text-sm text-destructive">{error}</p>
          ) : (
            <pre className="max-h-80 overflow-auto rounded-md bg-muted p-3 text-xs">
              {json}
            </pre>
          )}
          {footer}
        </div>
      </PopoverContent>
    </Popover>
  );
}
