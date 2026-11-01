import { IconShoppingCart } from "@tabler/icons-react";
import { useCallback, useMemo, useState } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import {
  categoryIcon,
  groupByCategory,
  type HardwareItem,
} from "@/shared/lib/hardware";
import { cn } from "@/shared/lib/utils";

import { DeskCorner } from "./components/DeskCorner";
import { ItemCard } from "./components/ItemCard";
import { ItemDialog } from "./components/ItemDialog";
import { SearchFilters } from "./components/SearchFilters";
import { ITEM_GRID } from "./styles";
import type { Cart, HardwarePageData } from "./types";
import { useCart } from "./useCart";
import { useHardwareDesk } from "./useHardwareDesk";
import {
  cartCount,
  filterItems,
  hardwareBlockedReason,
  hardwareLimitReason,
  setCartQuantity,
} from "./utils";

/**
 * The 3-request rule, said before it bites: one request with everything in it
 * beats several small ones.
 */
function requestTip(data: HardwarePageData): string {
  return `Put everything your team needs into one request. You're only allowed ${data.max_open_requests} requests at the same time.`;
}

// The hardware catalog, with the desk's three corner buttons: the team's
// requests (their own page), sending a 3D print, and the cart.
export default function HardwarePage() {
  const { cart, setCart, trimCart } = useCart();
  const desk = useHardwareDesk(trimCart);
  const [cartOpen, setCartOpen] = useState(false);

  return (
    // Full width on desktop, like the directory: a catalog wants columns.
    <div className="mx-auto max-w-2xl px-5 pt-4 pb-8 md:max-w-none md:px-8 md:pt-6">
      {/* Leave room for the three buttons pinned to the corner. */}
      <div className="pr-36">
        <h1 className="text-2xl font-light tracking-tight text-ink">
          Hardware &amp; 3D prints
        </h1>
      </div>
      <DeskCorner
        desk={desk}
        cart={cart}
        onCartChange={setCart}
        cartOpen={cartOpen}
        onCartOpenChange={setCartOpen}
      />

      <HardwareCatalog
        data={desk.hardware}
        loading={desk.loading}
        cart={cart}
        onCartChange={setCart}
        blockedReason={hardwareBlockedReason(desk.hardware)}
        limitReason={hardwareLimitReason(desk.hardware)}
        onOpenCart={() => setCartOpen(true)}
      />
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
