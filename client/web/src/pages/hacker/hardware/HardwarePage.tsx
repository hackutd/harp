import {
  IconClipboardList,
  IconPrinter,
  IconShoppingCart,
} from "@tabler/icons-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import { toast } from "sonner";

import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  categoryIcon,
  groupByCategory,
  type HardwareItem,
} from "@/shared/lib/hardware";
import { cn } from "@/shared/lib/utils";
import { useUserStore } from "@/shared/stores";

import { CartSheet } from "./components/CartSheet";
import { ItemCard } from "./components/ItemCard";
import { ItemDialog } from "./components/ItemDialog";
import { RequestSheet } from "./components/RequestSheet";
import { SearchFilters } from "./components/SearchFilters";
import { PrinterStrip } from "./prints/components/PrinterStrip";
import { PrintRequestSheet } from "./prints/components/PrintRequestSheet";
import { CORNER_BUTTON, COUNT_BADGE, ITEM_GRID } from "./styles";
import type { Cart, HardwarePageData } from "./types";
import { useHardwareDesk } from "./useHardwareDesk";
import {
  activeEntries,
  cartCount,
  describeCartChanges,
  entryId,
  filterItems,
  isOpenRequest,
  lastTeam,
  pruneCart,
  setCartQuantity,
} from "./utils";

const REQUESTS_PATH = "/app/hardware/requests";

/** The cart kept for this browser tab, so a reload or a detour keeps it. */
function readCart(key: string): Cart {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(key) ?? "{}");
    if (!saved || typeof saved !== "object") return {};
    return Object.fromEntries(
      Object.entries(saved).filter(
        (e): e is [string, number] =>
          typeof e[1] === "number" && Number.isInteger(e[1]) && e[1] > 0,
      ),
    );
  } catch {
    return {};
  }
}

/** Why the team can't request hardware right now, or null when they can. */
function hardwareBlockedReason(data: HardwarePageData | null): string | null {
  if (!data) return null;
  if (!data.requests_open) {
    return "Hardware requests open during hacking. You can look around in the meantime.";
  }
  if (!data.checked_in) return "Check in at the event to request hardware.";
  return null;
}

/** Set once the team is on the most open requests allowed. */
function hardwareLimitReason(data: HardwarePageData | null): string | null {
  // The same count the server checks on submit, lapsed holds included.
  if (
    !data ||
    data.requests.filter(isOpenRequest).length < data.max_open_requests
  ) {
    return null;
  }
  return `You're on ${data.max_open_requests} requests waiting on the desk, the most at once. Cancel one or wait for a decision.`;
}

/**
 * The 3-request rule, said before it bites: one request with everything in it
 * beats several small ones.
 */
function requestTip(data: HardwarePageData): string {
  return `Put everything your team needs into one request. You're only allowed ${data.max_open_requests} requests at the same time.`;
}

// The hardware catalog, with three buttons in the corner: the team's requests
// (their own page), sending a 3D print, and the cart.
export default function HardwarePage() {
  const navigate = useNavigate();
  const userId = useUserStore((s) => s.user?.id ?? "");
  const userEmail = useUserStore((s) => s.user?.email ?? "");

  // Kept for the browser tab, so a reload or a detour keeps it.
  const cartKey = `harp:hardware-cart:${userId}`;
  const [cart, setCart] = useState<Cart>(() => readCart(cartKey));
  useEffect(() => {
    try {
      sessionStorage.setItem(cartKey, JSON.stringify(cart));
    } catch {
      // Storage blocked: the cart still works until the tab closes.
    }
  }, [cartKey, cart]);
  // Fresh stock drops what ran out, and says so.
  const trimCart = useCallback((page: HardwarePageData) => {
    setCart((c) => {
      const pruned = pruneCart(c, page.items);
      const change = describeCartChanges(c, pruned, page.items);
      if (change) toast.info(change);
      return pruned;
    });
  }, []);

  const { hardware, prints, loading, setHardware, setPrints, reloadPrints } =
    useHardwareDesk(trimCart);

  const [cartOpen, setCartOpen] = useState(false);
  const [requestSheetOpen, setRequestSheetOpen] = useState(false);
  const [printSheetOpen, setPrintSheetOpen] = useState(false);

  const requests = useMemo(() => hardware?.requests ?? [], [hardware]);
  const jobs = useMemo(() => prints?.jobs ?? [], [prints]);
  const activeCount = activeEntries(requests, jobs).length;
  // The printers running the team's prints, marked as theirs.
  const myPrinters = new Set(
    jobs.flatMap((j) =>
      j.status === "printing" && j.printer_id ? [j.printer_id] : [],
    ),
  );
  const suggestedTeam = useMemo(
    () => lastTeam(requests, jobs, userEmail),
    [requests, jobs, userEmail],
  );
  const cartUnits = cartCount(cart);
  const blockedReason = hardwareBlockedReason(hardware);
  const limitReason = hardwareLimitReason(hardware);

  return (
    // Full width on desktop, like the directory: a catalog wants columns.
    <div className="mx-auto max-w-2xl px-5 pt-4 pb-8 md:max-w-none md:px-8 md:pt-6">
      {/* Leave room for the three buttons pinned to the corner. */}
      <div className="pr-36">
        <h1 className="text-2xl font-light tracking-tight text-ink">
          Hardware &amp; 3D prints
        </h1>
        <div className="fixed top-4 right-5 z-30 flex items-center gap-2 md:top-6 md:right-8">
          <Tooltip>
            <TooltipTrigger asChild>
              <Link
                to={REQUESTS_PATH}
                aria-label="Your team's requests"
                className={CORNER_BUTTON}
              >
                <IconClipboardList
                  className="size-[1.125rem]"
                  strokeWidth={1.5}
                />
                {activeCount > 0 && (
                  <span aria-hidden="true" className={COUNT_BADGE}>
                    {activeCount}
                  </span>
                )}
              </Link>
            </TooltipTrigger>
            <TooltipContent side="bottom">Your requests</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => setPrintSheetOpen(true)}
                aria-label="Send a 3D print"
                disabled={loading || !prints}
                className={CORNER_BUTTON}
              >
                <IconPrinter className="size-[1.125rem]" strokeWidth={1.5} />
              </button>
            </TooltipTrigger>
            {/* A look at the printers before opening the form, in the
                filters' frosted glass; the arrow (its only svg) matches. */}
            <TooltipContent
              side="bottom"
              align="end"
              className="w-[28rem] max-w-[calc(100vw-2rem)] border border-ink/10 bg-surface/60! p-4 text-ink shadow-xl backdrop-blur-xl [&_svg]:fill-surface/60"
            >
              <p className="mb-3 text-sm font-normal">3D prints</p>
              {prints ? (
                <PrinterStrip printers={prints.printers} mine={myPrinters} />
              ) : (
                <p className="text-xs font-light text-ink/65">
                  Loading printers…
                </p>
              )}
            </TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => setCartOpen(true)}
                aria-label={`Cart, ${cartUnits} ${cartUnits === 1 ? "item" : "items"}`}
                disabled={loading || !hardware}
                className={CORNER_BUTTON}
              >
                <IconShoppingCart
                  className="size-[1.125rem]"
                  strokeWidth={1.5}
                />
                {cartUnits > 0 && (
                  <span className={COUNT_BADGE}>{cartUnits}</span>
                )}
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">Your cart</TooltipContent>
          </Tooltip>
        </div>
      </div>

      <HardwareCatalog
        data={hardware}
        loading={loading}
        cart={cart}
        onCartChange={setCart}
        blockedReason={blockedReason}
        limitReason={limitReason}
        onOpenCart={() => setCartOpen(true)}
      />

      {hardware && (
        <CartSheet
          open={cartOpen}
          onOpenChange={setCartOpen}
          blockedReason={blockedReason ?? limitReason}
          items={hardware.items}
          cart={cart}
          onChange={(item, quantity) =>
            setCart((c) => setCartQuantity(c, item, quantity))
          }
          onClear={() => setCart({})}
          onRequest={() => {
            setCartOpen(false);
            setRequestSheetOpen(true);
          }}
          requests={requests}
          onOpenOrder={(entry) => {
            setCartOpen(false);
            navigate(`${REQUESTS_PATH}?request=${entryId(entry)}`);
          }}
        />
      )}

      {hardware && (
        <RequestSheet
          open={requestSheetOpen}
          onOpenChange={setRequestSheetOpen}
          items={hardware.items}
          cart={cart}
          onCartChange={setCart}
          blockedReason={blockedReason ?? limitReason}
          schema={hardware.schema}
          maxTeamSize={hardware.max_team_size}
          maxOpenRequests={hardware.max_open_requests}
          userEmail={userEmail}
          suggestedTeam={suggestedTeam}
          onSubmitted={(request) => {
            setRequestSheetOpen(false);
            setCart({});
            setHardware((d) =>
              d ? { ...d, requests: [request, ...d.requests] } : d,
            );
          }}
        />
      )}

      {prints && (
        <PrintRequestSheet
          open={printSheetOpen}
          onOpenChange={setPrintSheetOpen}
          page={prints}
          userEmail={userEmail}
          suggestedTeam={suggestedTeam}
          fixing={null}
          onSaved={(job) => {
            setPrintSheetOpen(false);
            setPrints((p) => (p ? { ...p, jobs: [job, ...p.jobs] } : p));
            void reloadPrints();
          }}
        />
      )}
    </div>
  );
}

interface HardwareCatalogProps {
  data: HardwarePageData | null;
  loading: boolean;
  cart: Cart;
  onCartChange: React.Dispatch<React.SetStateAction<Cart>>;
  /** Why the team can't fill the cart right now, if it can't. */
  blockedReason: string | null;
  /** Shown when the team is already on the most open requests allowed. */
  limitReason: string | null;
  onOpenCart: () => void;
}

function HardwareCatalog({
  data,
  loading,
  cart,
  onCartChange,
  blockedReason,
  limitReason,
  onOpenCart,
}: HardwareCatalogProps) {
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [openItemId, setOpenItemId] = useState<string | null>(null);

  const items = useMemo(() => data?.items ?? [], [data]);
  const categories = useMemo(
    () => groupByCategory(items).map(([c]) => c),
    [items],
  );
  const groups = useMemo(
    () => groupByCategory(filterItems(items, query, picked)),
    [items, query, picked],
  );
  // At the open-request cap the cart closes too: nothing in it could be sent.
  const canRequest = !!data?.requests_open && !!data.checked_in && !limitReason;
  const cartUnits = cartCount(cart);

  const handleOpenItem = useCallback(
    (item: HardwareItem) => setOpenItemId(item.id),
    [],
  );
  // Looked up live, so the dialog follows stock as the page refreshes.
  const openItem = items.find((i) => i.id === openItemId) ?? null;

  const handleQuantity = useCallback(
    (item: HardwareItem, quantity: number) => {
      onCartChange((c) => setCartQuantity(c, item, quantity));
    },
    [onCartChange],
  );

  if (loading) {
    return (
      <div className={cn("mt-6", ITEM_GRID)}>
        {[...Array(6)].map((_, i) => (
          <Skeleton key={i} className="h-60 w-full rounded-[3px]" />
        ))}
      </div>
    );
  }
  if (!data) return null;

  return (
    <div>
      <div className="mt-5 space-y-3">
        {(blockedReason || limitReason) && (
          <p className="rounded-xl border border-ink/10 p-4 text-sm font-light text-ink/85">
            {blockedReason ?? limitReason}
          </p>
        )}
        {!limitReason && (
          <p className="text-sm font-light text-ink/65">{requestTip(data)}</p>
        )}
      </div>

      <section className="mt-6">
        <SearchFilters
          query={query}
          onQueryChange={setQuery}
          placeholder="Search hardware"
          groups={[
            {
              label: "Category",
              options: categories.map((c) => ({
                value: c,
                label: c,
                icon: categoryIcon(c),
              })),
              picked,
              onChange: setPicked,
            },
          ]}
        />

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

      {/* Sticky rather than fixed, so it centres on the catalog column; on
          phones it sits just above the tab bar. */}
      {cartUnits > 0 && (
        <div className="sticky bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-20 mt-8 flex justify-center md:bottom-6">
          <button
            type="button"
            onClick={onOpenCart}
            className="flex h-12 items-center gap-2 rounded-full bg-tide px-6 text-sm font-normal text-white shadow-xl transition-colors hover:bg-tide-hover active:scale-[0.98]"
          >
            <IconShoppingCart className="size-[1.125rem]" strokeWidth={1.5} />
            {cartUnits} {cartUnits === 1 ? "item" : "items"} · Review request
          </button>
        </div>
      )}

      <ItemDialog
        item={openItem}
        quantity={openItem ? (cart[openItem.id] ?? 0) : 0}
        blockedReason={blockedReason ?? limitReason}
        onChange={handleQuantity}
        onClose={() => setOpenItemId(null)}
      />
    </div>
  );
}
