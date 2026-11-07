import { IconChevronLeft, IconExternalLink } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router";

import { Skeleton } from "@/components/ui/skeleton";
import { useTheme } from "@/shared/hooks";
import { safeExternalURL } from "@/shared/lib/external-url";
import { notionOpenURL } from "@/shared/lib/notion-embed";
import { cn } from "@/shared/lib/utils";
import type { HackerLink } from "@/types";

import { ChatPanel, useChatEnabled } from "../chat";
import { fetchHackerLinks } from "../dashboard/api";

// Embeds a Notion page configured as a hacker link (icon "notion"). The link's
// URL is the src from Notion's "Embed this page" snippet.
export default function NotionPage() {
  const navigate = useNavigate();
  const { linkId } = useParams<{ linkId: string }>();
  const theme = useTheme();
  const [link, setLink] = useState<HackerLink | null>(null);
  const [loading, setLoading] = useState(true);
  const chatEnabled = useChatEnabled();

  const url = safeExternalURL(link?.url) ?? "";

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      setLoading(true);
      const res = await fetchHackerLinks(controller.signal);
      if (controller.signal.aborted) return;
      if (res.status === 200 && res.data) {
        setLink(
          res.data.hacker_links.find(
            (l) => l.id === linkId && l.icon === "notion",
          ) ?? null,
        );
      }
      setLoading(false);
    };
    load();
    return () => controller.abort();
  }, [linkId]);

  return (
    <div
      className={cn(
        "flex h-[calc(100svh-6rem)] flex-col md:h-svh",
        chatEnabled &&
          "lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:grid-rows-[auto_minmax(0,1fr)] xl:grid-cols-[minmax(0,1fr)_400px]",
      )}
    >
      <div className="flex w-full items-center justify-between gap-3 px-3 pt-2 md:px-4 md:pt-3">
        <button
          type="button"
          onClick={() => navigate("/app")}
          aria-label="Back"
          className="-ml-1 flex size-9 items-center justify-center rounded-full text-ink transition-transform hover:-translate-x-1"
        >
          <IconChevronLeft className="size-5" strokeWidth={1.75} />
        </button>
        {url && (
          <a
            href={notionOpenURL(url)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-ink/10 px-3.5 py-1.5 text-xs font-light text-ink/65 transition-colors hover:text-ink"
          >
            <IconExternalLink className="size-3.5" strokeWidth={1.5} />
            Open in Notion
          </a>
        )}
      </div>

      <div className="mt-2 flex w-full flex-1 flex-col px-3 pb-3 md:px-4 md:pb-4">
        {loading ? (
          <Skeleton className="h-full min-h-[60vh] w-full rounded-sm" />
        ) : !url ? (
          <div className="flex flex-1 items-center justify-center rounded-sm border border-ink/10 bg-surface px-6 py-16 text-center">
            <p className="text-sm font-light text-ink/65">
              This page isn't available. Check back soon.
            </p>
          </div>
        ) : (
          <div className="min-h-0 flex-1 overflow-hidden rounded-sm border border-ink/10 bg-surface">
            <iframe
              src={url}
              title={link?.label ?? "Notion page"}
              className="h-full w-full"
              style={{ colorScheme: theme }}
              allowFullScreen
            />
          </div>
        )}
      </div>

      {/* Desktop: the assistant docks beside the hackerpack so hackers can
          ask while they read, as a card matching the embed's frame and
          gutters. Smaller screens keep the floating launcher. */}
      {chatEnabled && (
        <aside className="hidden min-h-0 pt-3 pr-4 pb-4 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:flex">
          <ChatPanel
            variant="panel"
            className="overflow-hidden rounded-sm border border-ink/10"
          />
        </aside>
      )}
    </div>
  );
}
