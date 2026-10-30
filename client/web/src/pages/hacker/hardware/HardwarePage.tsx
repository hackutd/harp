import {
  IconAdjustmentsHorizontal,
  IconClipboardList,
  IconSearch,
  IconShoppingCart,
  IconX,
} from "@tabler/icons-react";
import {
  createElement,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";

import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { errorAlert } from "@/shared/lib/api";
import {
  categoryIcon,
  groupByCategory,
  type HardwareItem,
  type HardwareRequest,
} from "@/shared/lib/hardware";
import { cn } from "@/shared/lib/utils";
import { useUserStore } from "@/shared/stores";
import type { ApiResponse } from "@/types";

import { cancelHardwareRequest, fetchHardwarePage } from "./api";
import { CartSheet } from "./components/CartSheet";
import { ItemCard } from "./components/ItemCard";
import { ItemDialog } from "./components/ItemDialog";
import { RequestCard } from "./components/RequestCard";
import { RequestSheet } from "./components/RequestSheet";
import type { Cart, HardwarePageData } from "./types";
import {
  cartCount,
  describeCartChanges,
  filterItems,
  isActiveRequest,
  pruneCart,
  setCartQuantity,
} from "./utils";

// Stock and the team's requests move while the page sits open: approvals,
// lapsing holds and checkouts all happen at the desk, not here.
const PAGE_POLL_MS = 30_000;

// The directory's columns and one step past, for a short card.
const ITEM_GRID =
  "grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 min-[1800px]:grid-cols-7";
// The requests panel widens a column per request, up to three, so one card
// isn't floating in a 72rem panel. Indexed by column count minus one.
const REQUEST_PANEL_WIDTH = ["w-[24rem]", "w-[48rem]", "w-[72rem]"];
const REQUEST_GRID = [
  "grid gap-3",
  "grid gap-3 md:grid-cols-2",
  "grid gap-3 md:grid-cols-2 xl:grid-cols-3",
];
const CORNER_BUTTON =
  "relative flex size-10 shrink-0 items-center justify-center rounded-full border border-ink/15 bg-ink/5 text-ink shadow-[inset_0_1px_0_rgb(255_255_255/0.18)] backdrop-blur-md backdrop-saturate-150 transition-colors hover:bg-ink/10 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/40 disabled:opacity-40 data-[state=open]:bg-ink/10";

// Same chips as the directory's filters: a picked one is solid tide.
const CHIP_BASE =
  "inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-light transition-colors";
const chipClass = (selected: boolean) =>
  cn(
    CHIP_BASE,
    selected
      ? "border-transparent bg-tide text-white hover:bg-tide-hover"
      : "border-ink/10 text-ink/65 hover:text-ink",
  );

export default function HardwarePage() {
  const navigate = useNavigate();
  const userEmail = useUserStore((s) => s.user?.email ?? "");
  const [data, setData] = useState<HardwarePageData | null>(null);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [requestsOpen, setRequestsOpen] = useState(false);
  const [cart, setCart] = useState<Cart>({});
  const [cartOpen, setCartOpen] = useState(false);
  const [openItemId, setOpenItemId] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const applyPage = useCallback(
    (res: ApiResponse<HardwarePageData>) => {
      if (res.status === 200 && res.data) {
        const page = res.data;
        // A refresh on returning to the tab mustn't hand the open request
        // form a new schema object, which would wipe half-typed answers.
        setData((prev) =>
          prev && JSON.stringify(prev.schema) === JSON.stringify(page.schema)
            ? { ...page, schema: prev.schema }
            : page,
        );
        setCart((c) => {
          const pruned = pruneCart(c, page.items);
          const change = describeCartChanges(c, pruned, page.items);
          if (change) toast.info(change);
          return pruned;
        });
      } else if (res.status === 403) {
        // Not RSVPed: the tab isn't theirs yet.
        navigate("/app", { replace: true });
        return;
      } else {
        errorAlert(res);
      }
      setLoading(false);
    },
    [navigate],
  );
  const load = useCallback(
    () => fetchHardwarePage().then(applyPage),
    [applyPage],
  );

  useEffect(() => {
    const controller = new AbortController();
    void fetchHardwarePage(controller.signal).then((res) => {
      if (!controller.signal.aborted) applyPage(res);
    });
    return () => controller.abort();
  }, [applyPage]);

  // Catch up when the tab comes back, and keep up while it stays open.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, PAGE_POLL_MS);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      clearInterval(timer);
    };
  }, [load]);

  const items = useMemo(() => data?.items ?? [], [data]);
  const categories = useMemo(
    () => groupByCategory(items).map(([c]) => c),
    [items],
  );
  const groups = useMemo(
    () => groupByCategory(filterItems(items, query, picked)),
    [items, query, picked],
  );
  const requests = data?.requests ?? [];
  // Every request the team is on, the ones still in motion first.
  const teamRequests = [
    ...requests.filter(isActiveRequest),
    ...requests.filter((r) => !isActiveRequest(r)),
  ];
  const requestCols = Math.min(Math.max(teamRequests.length, 1), 3) - 1;
  const canRequest = !!data?.requests_open && !!data.checked_in;
  const cartUnits = cartCount(cart);
  const blockedReason = !data
    ? null
    : !data.requests_open
      ? "Hardware requests open during hacking. Look around in the meantime."
      : !data.checked_in
        ? "Check in at the event to request hardware."
        : null;

  const handleOpenItem = useCallback(
    (item: HardwareItem) => setOpenItemId(item.id),
    [],
  );
  // Looked up live, so the dialog follows stock as the page refreshes.
  const openItem = items.find((i) => i.id === openItemId) ?? null;

  const handleQuantity = useCallback((item: HardwareItem, quantity: number) => {
    setCart((c) => setCartQuantity(c, item, quantity));
  }, []);

  const handleSubmitted = (request: HardwareRequest) => {
    setSheetOpen(false);
    setCart({});
    setData((d) => (d ? { ...d, requests: [request, ...d.requests] } : d));
  };

  const handleCancel = async (id: string) => {
    setCancellingId(id);
    const res = await cancelHardwareRequest(id);
    setCancellingId(null);
    if (res.status === 200) {
      toast.success("Request cancelled");
      void load();
    } else {
      errorAlert(res);
      // The desk got there first: show the request where it is now.
      if (res.status === 409) void load();
    }
  };

  return (
    // Full width on desktop, like the directory: a catalog wants columns.
    <div className="mx-auto max-w-2xl px-5 pt-4 pb-8 md:max-w-none md:px-8 md:pt-6">
      <div className="min-w-0">
        {/* Leave room for the requests and cart controls pinned to the corner. */}
        <div className="pr-24">
          <h1 className="text-2xl font-light tracking-tight text-ink">
            Request and Rent Hardware
          </h1>
          <Popover open={requestsOpen} onOpenChange={setRequestsOpen}>
            <div className="fixed top-4 right-5 z-30 flex items-center gap-2 md:top-6 md:right-8">
              <PopoverTrigger asChild>
                <button
                  type="button"
                  aria-label="Your team's requests"
                  title="Your team's requests"
                  disabled={loading || !data}
                  className={cn(CORNER_BUTTON, "data-[state=open]:invisible")}
                >
                  <IconClipboardList
                    className="size-[1.125rem]"
                    strokeWidth={1.5}
                  />
                  {teamRequests.length > 0 && (
                    <span
                      aria-hidden="true"
                      className="absolute -top-1 -right-1 min-w-5 rounded-full bg-tide px-1.5 text-center text-[11px] leading-5 text-white tabular-nums"
                    >
                      {teamRequests.length}
                    </span>
                  )}
                </button>
              </PopoverTrigger>
              <button
                type="button"
                onClick={() => {
                  setRequestsOpen(false);
                  setCartOpen(true);
                }}
                aria-label={`Cart, ${cartUnits} ${cartUnits === 1 ? "item" : "items"}`}
                disabled={loading || !data}
                className={CORNER_BUTTON}
              >
                <IconShoppingCart
                  className="size-[1.125rem]"
                  strokeWidth={1.5}
                />
                {cartUnits > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-5 rounded-full bg-tide px-1.5 text-center text-[11px] leading-5 text-white tabular-nums">
                    {cartUnits}
                  </span>
                )}
              </button>
            </div>
            {/* Overlap the trigger: the 40px close button sits at the same
                coordinates, inset 8px from the panel's top and right edges. */}
            <PopoverContent
              align="end"
              alignOffset={-8}
              side="bottom"
              sideOffset={-48}
              avoidCollisions={false}
              aria-labelledby="hardware-requests-title"
              className={cn(
                "flex max-h-[calc(100dvh-1rem)] max-w-[calc(100vw-5rem)] origin-top-right flex-col overflow-hidden rounded-xl border-ink/10 bg-surface/60! p-0 text-ink shadow-xl backdrop-blur-xl md:max-h-[calc(100dvh-2rem)] md:max-w-[calc(100vw-6.5rem)]",
                REQUEST_PANEL_WIDTH[requestCols],
              )}
            >
              <div className="flex shrink-0 items-center justify-between gap-3 pt-[7px] pr-[7px] pb-3 pl-4">
                <h2
                  id="hardware-requests-title"
                  className="text-lg font-light tracking-tight"
                >
                  Your team&apos;s requests
                </h2>
                <button
                  type="button"
                  onClick={() => setRequestsOpen(false)}
                  aria-label="Close requests"
                  className={CORNER_BUTTON}
                >
                  <IconX className="size-[1.125rem]" strokeWidth={1.5} />
                </button>
              </div>
              <div className="min-h-0 overflow-y-auto overscroll-contain px-4 pb-4">
                {teamRequests.length > 0 ? (
                  <div className={REQUEST_GRID[requestCols]}>
                    {teamRequests.map((r) => (
                      <RequestCard
                        key={r.id}
                        request={r}
                        cancelling={cancellingId === r.id}
                        onCancel={handleCancel}
                      />
                    ))}
                  </div>
                ) : (
                  <p className="py-4 text-sm font-light text-ink/65">
                    No requests yet. Add hardware to your cart to get started.
                  </p>
                )}
              </div>
            </PopoverContent>
          </Popover>
        </div>

        {loading ? (
          <div className={cn("mt-6", ITEM_GRID)}>
            {[...Array(6)].map((_, i) => (
              <Skeleton key={i} className="h-60 w-full rounded-[3px]" />
            ))}
          </div>
        ) : !data ? null : (
          <>
            {blockedReason && (
              <p className="mt-5 rounded-xl border border-ink/10 p-4 text-sm font-light text-ink/85">
                {blockedReason}
              </p>
            )}

            <section className="mt-6">
              <Popover open={filtersOpen} onOpenChange={setFiltersOpen}>
                <PopoverAnchor className="flex gap-2">
                  <div className="relative flex-1">
                    <IconSearch
                      className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-ink/55"
                      strokeWidth={1.5}
                    />
                    <Input
                      type="search"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Search hardware"
                      aria-label="Search hardware"
                      className="h-11 rounded-full pl-10 shadow-none focus-visible:border-ink/40 focus-visible:ring-0"
                    />
                  </div>
                  {categories.length > 1 && (
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        className={cn(
                          chipClass(filtersOpen || picked.length > 0),
                          "h-11",
                        )}
                      >
                        <IconAdjustmentsHorizontal
                          className="size-4"
                          strokeWidth={1.5}
                        />
                        <span className="hidden sm:inline">Filters</span>
                        {picked.length > 0 && <span>{picked.length}</span>}
                      </button>
                    </PopoverTrigger>
                  )}
                </PopoverAnchor>
                {/* Floats over the catalog under the Filters button, solid so
                    the cards don't show through. */}
                <PopoverContent
                  align="end"
                  side="bottom"
                  sideOffset={12}
                  avoidCollisions={false}
                  className="max-h-(--radix-popover-content-available-height) w-[26rem] max-w-(--radix-popover-trigger-width) space-y-3 overflow-y-auto rounded-xl border-ink/10 bg-surface p-4 text-ink shadow-xl"
                >
                  <div>
                    <p className="text-xs text-ink">Category</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {categories.map((c) => (
                        <button
                          key={c}
                          type="button"
                          aria-pressed={picked.includes(c)}
                          onClick={() =>
                            setPicked((list) =>
                              list.includes(c)
                                ? list.filter((v) => v !== c)
                                : [...list, c],
                            )
                          }
                          className={chipClass(picked.includes(c))}
                        >
                          {createElement(categoryIcon(c), {
                            className: "size-4",
                            strokeWidth: 1.5,
                          })}
                          {c}
                        </button>
                      ))}
                    </div>
                  </div>
                  {picked.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setPicked([])}
                      className="text-sm font-light text-ink/65 hover:text-ink"
                    >
                      Clear filters
                    </button>
                  )}
                </PopoverContent>
              </Popover>

              {items.length === 0 ? (
                <p className="pt-12 text-center text-sm font-light text-ink/65">
                  No hardware listed yet. Check back soon.
                </p>
              ) : groups.length === 0 ? (
                <p className="pt-12 text-center text-sm font-light text-ink/65">
                  Nothing matches that search.
                </p>
              ) : (
                groups.map(([name, groupItems]) => {
                  const Icon = categoryIcon(name);
                  return (
                    <div key={name} className="mt-8">
                      <h2 className="mb-3 flex items-center gap-2 text-base font-normal text-ink">
                        <Icon className="size-5 text-ink" strokeWidth={1.5} />
                        {name}
                      </h2>
                      <div className={ITEM_GRID}>
                        {groupItems.map((item) => (
                          <ItemCard
                            key={item.id}
                            item={item}
                            quantity={cart[item.id] ?? 0}
                            canRequest={canRequest}
                            onChange={handleQuantity}
                            onOpen={handleOpenItem}
                          />
                        ))}
                      </div>
                    </div>
                  );
                })
              )}
            </section>

            <ItemDialog
              item={openItem}
              quantity={openItem ? (cart[openItem.id] ?? 0) : 0}
              blockedReason={blockedReason}
              onChange={handleQuantity}
              onClose={() => setOpenItemId(null)}
            />

            <CartSheet
              open={cartOpen}
              onOpenChange={setCartOpen}
              blockedReason={blockedReason}
              items={items}
              cart={cart}
              onChange={handleQuantity}
              onClear={() => setCart({})}
              onRequest={() => {
                setCartOpen(false);
                setSheetOpen(true);
              }}
            />

            <RequestSheet
              open={sheetOpen}
              onOpenChange={setSheetOpen}
              items={items}
              cart={cart}
              onCartChange={setCart}
              schema={data.schema}
              maxTeamSize={data.max_team_size}
              userEmail={userEmail}
              onSubmitted={handleSubmitted}
            />
          </>
        )}
      </div>
    </div>
  );
}
