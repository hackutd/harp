import { useEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { FilterTabs, SearchBar } from "@/pages/admin/_shared";
import {
  formatClock,
  type HardwareRequest,
  hardwareStage,
  lineQuantity,
  memberName,
  STAGE_LABELS,
} from "@/shared/lib/hardware";
import { cn } from "@/shared/lib/utils";

import { REQUEST_POLL_MS } from "../constants";
import { useHardwareStore } from "../store";
import type { HardwareFilter } from "../types";
import { STAGE_BADGES } from "../utils";
import {
  type RequestAction,
  RequestActionDialog,
} from "./RequestActionDialogs";
import { RequestDetail } from "./RequestDetail";

function rowTime(req: HardwareRequest): string {
  switch (hardwareStage(req)) {
    case "held":
      return `Pick up by ${formatClock(req.pickup_by!)}`;
    case "expired":
      return `Lapsed ${formatClock(req.pickup_by!)}`;
    case "out":
      return `Out since ${formatClock(req.checked_out_at!)}`;
    default:
      return `Asked ${formatClock(req.created_at)}`;
  }
}

export function RequestsTab() {
  const requests = useHardwareStore((s) => s.requests);
  const counts = useHardwareStore((s) => s.counts);
  const schema = useHardwareStore((s) => s.schema);
  const items = useHardwareStore((s) => s.items);
  const loading = useHardwareStore((s) => s.requestsLoading);
  const filter = useHardwareStore((s) => s.filter);
  const query = useHardwareStore((s) => s.query);
  const selectedId = useHardwareStore((s) => s.selectedId);
  const { fetchRequests, fetchItems, setFilter, setQuery, select } =
    useHardwareStore.getState();

  const [search, setSearch] = useState(query);
  // The dialog keeps the request it was opened on, so a poll that reorders
  // the list can't swap another team in underneath it; if that request moved
  // on meanwhile, the server refuses with a conflict.
  const [active, setActive] = useState<{
    action: RequestAction;
    request: HardwareRequest;
  } | null>(null);
  const selected = requests.find((r) => r.id === selectedId) ?? null;

  useEffect(() => {
    const controller = new AbortController();
    void fetchRequests(controller.signal);
    // The desk laptop stays on this page: new requests and lapsing holds
    // show up without a reload.
    const timer = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      void fetchRequests(undefined, true);
      void fetchItems();
    }, REQUEST_POLL_MS);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [fetchRequests, fetchItems]);

  useEffect(() => {
    if (search === query) return;
    const timer = setTimeout(() => setQuery(search), 300);
    return () => clearTimeout(timer);
  }, [search, query, setQuery]);

  const options: { value: HardwareFilter; label: string; count?: number }[] = [
    { value: "pending", label: "Pending", count: counts.pending },
    { value: "held", label: "Awaiting pickup", count: counts.held },
    { value: "expired", label: "Expired", count: counts.expired },
    { value: "out", label: "Checked out", count: counts.out },
    { value: "closed", label: "Closed", count: counts.closed },
    { value: "all", label: "All" },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="@container flex shrink-0 items-center justify-between gap-3">
        <FilterTabs
          options={options}
          value={filter}
          onValueChange={(v) => setFilter(v as HardwareFilter)}
          aria-label="Request status"
        />
        <SearchBar value={search} onChange={setSearch} />
      </div>

      <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-[minmax(260px,340px)_1fr]">
        <Card className="min-h-0 overflow-y-auto py-0">
          {loading && requests.length === 0 ? (
            <div className="space-y-2 p-3">
              {[...Array(5)].map((_, i) => (
                <Skeleton key={i} className="h-16 w-full" />
              ))}
            </div>
          ) : requests.length === 0 ? (
            <p className="p-8 text-center text-sm text-muted-foreground">
              {query ? "No requests match that search." : "Nothing here."}
            </p>
          ) : (
            <ul className="divide-y">
              {requests.map((req) => {
                const stage = hardwareStage(req);
                const summary = req.lines
                  .filter((l) => lineQuantity(l, stage) > 0)
                  .map((l) => `${lineQuantity(l, stage)}× ${l.name}`)
                  .join(", ");
                return (
                  <li key={req.id}>
                    <button
                      type="button"
                      onClick={() => select(req.id)}
                      className={cn(
                        "w-full px-4 py-3 text-left transition-colors hover:bg-muted/50",
                        req.id === selectedId && "bg-muted",
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-medium">
                          {req.members[0] ? memberName(req.members[0]) : "Team"}
                          {req.members.length > 1 && (
                            <span className="font-normal text-muted-foreground">
                              {" "}
                              +{req.members.length - 1}
                            </span>
                          )}
                        </span>
                        {filter === "all" || filter === "closed" ? (
                          <Badge className={STAGE_BADGES[stage]}>
                            {STAGE_LABELS[stage]}
                          </Badge>
                        ) : (
                          <span className="shrink-0 text-xs text-muted-foreground">
                            {rowTime(req)}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                        {summary || "No items"}
                      </p>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card className="min-h-0 overflow-y-auto p-6">
          {selected ? (
            <RequestDetail
              request={selected}
              items={items}
              schema={schema}
              onAction={(action) => setActive({ action, request: selected })}
            />
          ) : (
            <p className="py-16 text-center text-sm text-muted-foreground">
              Pick a request to see the team, their answers and what to do next.
            </p>
          )}
        </Card>
      </div>

      <RequestActionDialog
        action={active?.action ?? null}
        request={active?.request ?? null}
        onClose={() => setActive(null)}
      />
    </div>
  );
}
