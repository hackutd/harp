import { IconFileText, IconRefresh } from "@tabler/icons-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/shared/lib/utils";

import { useChatbotStore } from "../store";
import { hackerpackIsStale, hackerpackSummary } from "../utils";

// Keyed on the saved link by the card, so the input starts from it again
// whenever it loads or changes.
function LinkForm({ savedUrl }: { savedUrl: string }) {
  const saving = useChatbotStore((s) => s.saving);
  const saveHackerpackUrl = useChatbotStore((s) => s.saveHackerpackUrl);
  const [value, setValue] = useState(savedUrl);
  const dirty = value.trim() !== savedUrl;

  const handleSave = async () => {
    const url = value.trim();
    if (await saveHackerpackUrl(url)) {
      toast.success(
        url ? "Link saved. Refresh to read it." : "Hackerpack link removed",
      );
    }
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (dirty) void handleSave();
      }}
      className="space-y-1.5"
    >
      <Label htmlFor="chatbot-hackerpack-url">Notion link</Label>
      <div className="flex gap-2">
        <Input
          id="chatbot-hackerpack-url"
          type="url"
          inputMode="url"
          placeholder="https://your-hackathon.notion.site/…"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="min-w-0 flex-1"
        />
        <Button type="submit" variant="outline" disabled={!dirty || saving}>
          Save
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        The hackerpack&apos;s public link, from Share → Publish in Notion, or
        its embed link.
      </p>
    </form>
  );
}

/**
 * The assistant's copy of the hackerpack: read from the saved Notion link
 * when a super admin clicks Refresh, never on its own.
 */
export function HackerpackCard() {
  const hackerpack = useChatbotStore((s) => s.hackerpack);
  const refreshing = useChatbotStore((s) => s.refreshing);
  const refreshHackerpack = useChatbotStore((s) => s.refreshHackerpack);
  const [viewing, setViewing] = useState(false);

  const savedUrl = hackerpack?.url ?? "";
  const pages = hackerpack?.pages ?? [];
  const warnings = hackerpack?.warnings ?? [];
  const stale = hackerpackIsStale(hackerpack);

  const handleRefresh = async () => {
    const result = await refreshHackerpack();
    if (!result) return;
    if (result.warnings.length > 0) {
      toast.warning(`Read ${result.pages.length} pages; some couldn't be read`);
    } else {
      toast.success(`Read ${result.pages.length} pages from Notion`);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Hackerpack</CardTitle>
        <CardDescription>
          The assistant answers from this Notion page and every page and
          database row under it. It doesn&apos;t update on its own, so refresh
          it after you edit the hackerpack or change the link.
        </CardDescription>
        <CardAction>
          <Button
            size="sm"
            onClick={handleRefresh}
            disabled={refreshing || !savedUrl}
          >
            <IconRefresh
              className={cn(
                "size-4",
                refreshing && "animate-spin motion-reduce:animate-none",
              )}
            />
            {refreshing ? "Reading Notion…" : "Refresh"}
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-3">
        {hackerpack && <LinkForm key={savedUrl} savedUrl={savedUrl} />}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm">{hackerpackSummary(hackerpack)}</p>
          {pages.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setViewing(true)}
            >
              <IconFileText className="size-4" />
              View text
            </Button>
          )}
        </div>

        {stale && (
          <p className="text-sm text-amber-600 dark:text-amber-400">
            The assistant is still using the copy read from{" "}
            <span className="break-all">
              {hackerpack?.source_url || "an earlier link"}
            </span>
            . Refresh to read the new link.
          </p>
        )}

        {warnings.length > 0 && (
          <ul className="space-y-1 rounded-md border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
            {warnings.map((warning) => (
              <li key={warning} className="break-words">
                {warning}
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      <Dialog open={viewing} onOpenChange={setViewing}>
        <DialogContent className="flex max-h-[85svh] flex-col sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Hackerpack text</DialogTitle>
            <DialogDescription>
              Exactly what the assistant reads, page by page.
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain pr-1">
            {pages.map((page, i) => (
              <section key={`${page.url}-${i}`}>
                <h3 className="text-sm font-medium">
                  {page.title || "Untitled page"}
                </h3>
                <pre className="mt-1 font-sans text-xs leading-relaxed break-words whitespace-pre-wrap text-muted-foreground">
                  {page.text}
                </pre>
              </section>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
