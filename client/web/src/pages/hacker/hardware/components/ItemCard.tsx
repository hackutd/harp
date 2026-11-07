import { IconId, IconMinus, IconPlus } from "@tabler/icons-react";
import { createElement, memo } from "react";

import { categoryIcon, type HardwareItem } from "@/shared/lib/hardware";
import { cn } from "@/shared/lib/utils";

import { stockLevel } from "../utils";

interface QuantityStepperProps {
  name: string;
  quantity: number;
  /** The lowest it goes; 0 by default, which takes it out of the cart. */
  min?: number;
  max: number;
  onChange: (quantity: number) => void;
}

export function QuantityStepper({
  name,
  quantity,
  min = 0,
  max,
  onChange,
}: QuantityStepperProps) {
  const button =
    "flex size-11 items-center justify-center rounded-full border border-ink/15 text-ink transition-colors hover:bg-surface-2 active:scale-[0.98] disabled:opacity-40";
  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        className={button}
        onClick={() => onChange(quantity - 1)}
        disabled={quantity <= min}
        aria-label={`One fewer ${name}`}
      >
        <IconMinus className="size-4" strokeWidth={1.75} />
      </button>
      <span
        className="w-8 text-center text-base tabular-nums text-ink"
        aria-live="polite"
      >
        {quantity}
      </span>
      <button
        type="button"
        className={button}
        onClick={() => onChange(quantity + 1)}
        disabled={quantity >= max}
        aria-label={`One more ${name}`}
      >
        <IconPlus className="size-4" strokeWidth={1.75} />
      </button>
    </div>
  );
}

interface ItemPhotoProps {
  item: HardwareItem;
  /** Units of it in the cart, tagged on the photo. */
  quantity: number;
  /** The card's short photo; the details dialog shows the full 4:5. */
  short?: boolean;
}

/** An item's photo (or category icon) with its stock and cart tags. */
export function ItemPhoto({ item, quantity, short = false }: ItemPhotoProps) {
  const level = stockLevel(item);
  return (
    <div
      className={cn(
        "polaroid-photo relative w-full overflow-hidden",
        short && "polaroid-photo-short",
      )}
    >
      {item.photo_url ? (
        <img
          src={item.photo_url}
          alt=""
          loading="lazy"
          decoding="async"
          className={cn(
            "size-full object-cover",
            level === "out" && "opacity-40 grayscale",
          )}
        />
      ) : (
        <span
          aria-hidden
          className={cn(
            "flex size-full items-center justify-center",
            level === "out" ? "opacity-25" : "opacity-60",
          )}
        >
          {createElement(categoryIcon(item.category), {
            className: short ? "size-12" : "size-20",
            strokeWidth: 1.25,
          })}
        </span>
      )}
      {level !== "ok" && (
        <span className="absolute top-2 left-2 rounded-full bg-black/75 px-2.5 py-1 text-[11px] font-medium text-white">
          {level === "out" ? "Out" : `Only ${item.available} left`}
        </span>
      )}
      {quantity > 0 && (
        <span className="absolute top-2 right-2 rounded-full bg-tide px-2.5 py-1 text-[11px] font-medium text-white tabular-nums">
          {quantity} in cart
        </span>
      )}
      {item.requires_team_licenses && (
        <span className="absolute bottom-2 left-2 flex items-center gap-1 rounded-full bg-black/75 px-2.5 py-1 text-[11px] font-medium text-white">
          <IconId className="size-3.5" strokeWidth={1.75} aria-hidden />
          Whole team&apos;s licenses
        </span>
      )}
    </div>
  );
}

interface CartControlsProps {
  item: HardwareItem;
  quantity: number;
  onChange: (item: HardwareItem, quantity: number) => void;
  className?: string;
}

/** "Add to cart", then a stepper once it's in. */
export function CartControls({
  item,
  quantity,
  onChange,
  className,
}: CartControlsProps) {
  return quantity === 0 ? (
    <button
      type="button"
      onClick={() => onChange(item, 1)}
      className={cn(
        "h-11 w-full rounded-full border border-current/15 text-sm font-light transition-colors hover:bg-current/5 active:scale-[0.98]",
        className,
      )}
    >
      Add to cart
    </button>
  ) : (
    <div className={cn("flex justify-center", className)}>
      <QuantityStepper
        name={item.name}
        quantity={quantity}
        max={item.available}
        onChange={(q) => onChange(item, q)}
      />
    </div>
  );
}

interface ItemCardProps {
  item: HardwareItem;
  quantity: number;
  canRequest: boolean;
  onChange: (item: HardwareItem, quantity: number) => void;
  onOpen: (item: HardwareItem) => void;
}

/**
 * One item as a print, like the directory's polaroids but with a shorter
 * photo. The print opens the item's details; the cart controls sit below it.
 */
export const ItemCard = memo(function ItemCard({
  item,
  quantity,
  canRequest,
  onChange,
  onOpen,
}: ItemCardProps) {
  const level = stockLevel(item);

  return (
    <article className="polaroid flex flex-col">
      <button
        type="button"
        onClick={() => onOpen(item)}
        aria-label={`${item.name}, details`}
        className="flex flex-1 flex-col text-left outline-none focus-visible:ring-2 focus-visible:ring-ice/50"
      >
        <ItemPhoto item={item} quantity={quantity} short />
        <span className="block w-full px-0.5 py-3">
          <span className="block truncate text-sm leading-tight font-medium">
            {item.name}
          </span>
          <span className="mt-1 line-clamp-2 text-xs opacity-70">
            {item.description || "\u00a0"}
          </span>
          <span className="mt-1 block text-xs opacity-70">
            {level === "out"
              ? "All taken for now"
              : `${item.available} available`}
          </span>
        </span>
      </button>

      {canRequest && level !== "out" && (
        <CartControls
          item={item}
          quantity={quantity}
          onChange={onChange}
          className="mb-3"
        />
      )}
    </article>
  );
});
