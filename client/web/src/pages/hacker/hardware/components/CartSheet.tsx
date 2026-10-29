import { IconShoppingCart, IconX } from "@tabler/icons-react";
import { createElement } from "react";

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { useIsMobile } from "@/shared/hooks";
import { categoryIcon, type HardwareItem } from "@/shared/lib/hardware";

import type { Cart } from "../types";
import { cartCount } from "../utils";
import { ConfirmDialog } from "./ConfirmDialog";
import { QuantityStepper } from "./ItemCard";

interface CartSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Why the cart can't fill yet, if it can't. */
  blockedReason: string | null;
  items: HardwareItem[];
  cart: Cart;
  onChange: (item: HardwareItem, quantity: number) => void;
  onClear: () => void;
  onRequest: () => void;
}

/** Everything the team has picked, opened from the cart icon. */
export function CartSheet({
  open,
  onOpenChange,
  blockedReason,
  items,
  cart,
  onChange,
  onClear,
  onRequest,
}: CartSheetProps) {
  const isMobile = useIsMobile();
  const chosen = items.filter((item) => cart[item.id]);
  const units = cartCount(cart);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side={isMobile ? "bottom" : "right"}
        onOpenAutoFocus={(e) => e.preventDefault()}
        className={
          isMobile
            ? "max-h-[90svh] overflow-y-auto rounded-t-xl p-5 pb-8"
            : "w-full overflow-y-auto p-6 sm:max-w-md"
        }
      >
        <div className="flex items-center gap-2 pr-8">
          <SheetTitle className="flex items-center gap-2 text-xl font-light tracking-tight">
            <IconShoppingCart className="size-5" strokeWidth={1.5} />
            Your cart
          </SheetTitle>
          {units > 0 && (
            <span className="rounded-full bg-tide px-2.5 py-0.5 text-xs text-white tabular-nums">
              {units}
            </span>
          )}
        </div>
        <SheetDescription className="text-sm font-light text-ink/65">
          {blockedReason ??
            "Approved requests are held for one hour at the hardware desk."}
        </SheetDescription>

        {chosen.length === 0 ? (
          <p className="mt-6 text-sm font-light text-ink/65">
            Nothing here yet. Add hardware from the catalog and it shows up
            here.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-ink/10">
            {chosen.map((item) => (
              <li key={item.id} className="flex gap-3 py-3">
                <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-ink/5">
                  {item.photo_url ? (
                    <img
                      src={item.photo_url}
                      alt=""
                      className="size-full object-cover"
                    />
                  ) : (
                    createElement(categoryIcon(item.category), {
                      className: "size-5 text-ink/65",
                      strokeWidth: 1.5,
                    })
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm text-ink">{item.name}</p>
                    <button
                      type="button"
                      onClick={() => onChange(item, 0)}
                      aria-label={`Remove ${item.name}`}
                      className="-mt-1 -mr-1 flex size-8 shrink-0 items-center justify-center rounded-full text-ink/55 transition-colors hover:bg-surface-2 hover:text-ink"
                    >
                      <IconX className="size-4" strokeWidth={1.75} />
                    </button>
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <span className="text-xs font-light text-ink/55">
                      {item.available} available
                    </span>
                    <QuantityStepper
                      name={item.name}
                      quantity={cart[item.id]}
                      max={item.available}
                      onChange={(q) => onChange(item, q)}
                    />
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-4 flex gap-2">
          {units > 0 && (
            <ConfirmDialog
              trigger={
                <button
                  type="button"
                  className="h-12 shrink-0 rounded-full border border-ink/15 px-5 text-sm font-light text-ink transition-colors hover:bg-surface-2 active:scale-[0.98]"
                >
                  Clear cart
                </button>
              }
              title="Clear your cart?"
              description={`This removes all ${units} ${units === 1 ? "item" : "items"} from your cart. Nothing has been requested yet, so no one else is affected.`}
              cancelLabel="Keep them"
              confirmLabel="Clear cart"
              onConfirm={onClear}
            />
          )}
          <button
            type="button"
            onClick={onRequest}
            disabled={units === 0}
            className="h-12 flex-1 rounded-full bg-tide text-sm font-normal text-white transition-colors hover:bg-tide-hover active:scale-[0.98] disabled:opacity-40 disabled:hover:bg-tide"
          >
            {units === 0
              ? "Request hardware"
              : `Request ${units} ${units === 1 ? "item" : "items"}`}
          </button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
