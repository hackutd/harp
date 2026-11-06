import { IconX } from "@tabler/icons-react";
import {
  format,
  formatDistanceToNow,
  isToday,
  isYesterday,
  parseISO,
} from "date-fns";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";

import { Skeleton } from "@/components/ui/skeleton";
import type { NotificationFeedItem } from "@/types";

import { getNotificationFeed, markNotificationsSeen } from "./api";
import { NotificationRow } from "./components/NotificationRow";
import { useNotificationsStore } from "./store";
import { isUnseen, notificationHref } from "./utils";

function groupLabel(date: Date): string {
  if (isToday(date)) return "Today";
  if (isYesterday(date)) return "Yesterday";
  return format(date, "MMMM d");
}

function itemDate(item: NotificationFeedItem): Date {
  return parseISO(item.sent_at ?? item.scheduled_at);
}

export default function NotificationsPage() {
  const navigate = useNavigate();
  const [items, setItems] = useState<NotificationFeedItem[]>([]);
  // Last-seen time from before this visit, so this visit's dots stay lit
  // even though opening the page marks everything seen.
  const [seenAt, setSeenAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      const res = await getNotificationFeed(controller.signal);
      if (controller.signal.aborted) return;
      if (res.status === 200 && res.data) {
        setItems(res.data.notifications ?? []);
        setSeenAt(res.data.seen_at);
        void markNotificationsSeen();
        useNotificationsStore.getState().clear();
      }
      setLoading(false);
    };
    load();
    return () => controller.abort();
  }, []);

  const groups = useMemo(() => {
    const map = new Map<string, NotificationFeedItem[]>();
    for (const item of items) {
      const label = groupLabel(itemDate(item));
      const list = map.get(label) ?? [];
      list.push(item);
      map.set(label, list);
    }
    return [...map.entries()];
  }, [items]);

  return (
    <div className="mx-auto max-w-2xl px-5 pt-4 pb-8 md:max-w-5xl md:px-8 md:pt-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-light tracking-tight text-ink">
          Notifications
        </h1>
        {/* Mobile only: the tab bar has no Notifications tab, desktop has the sidebar */}
        <button
          type="button"
          onClick={() => navigate("/app")}
          aria-label="Close"
          className="flex size-10 shrink-0 items-center justify-center rounded-full bg-surface text-ink transition-colors outline-none hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ink/40 md:hidden theme-light:border theme-light:border-ink/10"
        >
          <IconX className="size-4.5" strokeWidth={1.75} />
        </button>
      </div>

      {loading ? (
        <div className="mt-6 space-y-3">
          <Skeleton className="h-16 w-full rounded-lg" />
          <Skeleton className="h-16 w-full rounded-lg" />
          <Skeleton className="h-16 w-full rounded-lg" />
        </div>
      ) : items.length === 0 ? (
        <p className="pt-12 text-center text-sm font-light text-ink/65">
          No notifications yet.
        </p>
      ) : (
        <div className="mt-4 space-y-6">
          {groups.map(([label, groupItems]) => (
            <section key={label}>
              <h2 className="mb-2 text-xs font-light text-ink/65">{label}</h2>
              {/* One card per day, rows split by hairlines */}
              <div className="divide-y divide-ink/10 overflow-hidden rounded-lg bg-surface theme-light:border theme-light:border-ink/10">
                {groupItems.map((item) => (
                  <NotificationRow
                    key={item.id}
                    href={notificationHref(item)}
                    unseen={isUnseen(item, seenAt)}
                  >
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="truncate text-sm font-normal text-ink">
                        {item.title}
                      </p>
                      <span className="shrink-0 text-[11px] font-light text-ink/65">
                        {formatDistanceToNow(itemDate(item), {
                          addSuffix: true,
                        })}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs font-light text-ink/65">
                      {item.body}
                    </p>
                  </NotificationRow>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
