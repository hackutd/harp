import { IconMinus, IconPlus } from "@tabler/icons-react";
import { createElement, memo } from "react";

import { categoryIcon, type HardwareItem } from "@/shared/lib/hardware";
import { cn } from "@/shared/lib/utils";

import { pillClass } from "../../components/tones";
import { stockLevel } from "../utils";

interface QuantityStepperProps {
  name: string;
  quantity: number;
  max: number;
  onChange: (quantity: number) => void;
}

export function QuantityStepper({
  name,
  quantity,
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
        disabled={quantity <= 0}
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

interface ItemCardProps {
  item: HardwareItem;
  quantity: number;
  canRequest: boolean;
  onChange: (item: HardwareItem, quantity: number) => void;
}

export const ItemCard = memo(function ItemCard({
  item,
  quantity,
  canRequest,
  onChange,
}: ItemCardProps) {
  const level = stockLevel(item);

  return (
    <article
      className={cn(
        "flex gap-4 rounded-xl border bg-surface p-4 transition-colors",
        quantity > 0 ? "border-ice/30" : "border-ink/10",
      )}
    >
      <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-ink/5">
        {item.photo_url ? (
          <img
            src={item.photo_url}
            alt=""
            loading="lazy"
            className="size-full object-cover"
          />
        ) : (
          createElement(categoryIcon(item.category), {
            className: "size-7 text-ink/65",
            strokeWidth: 1.5,
          })
        )}
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-base font-normal text-ink">{item.name}</h3>
          {level === "out" && (
            <span className={cn(pillClass("neutral"), "shrink-0")}>Out</span>
          )}
        </div>
        {item.description && (
          <p className="mt-1 text-sm font-light text-ink/65">
            {item.description}
          </p>
        )}

        <div className="mt-auto flex items-center justify-between gap-2 pt-3">
          <p className="text-xs font-light text-ink/55">
            {level === "low" ? (
              <span className="text-ice">Only {item.available} left</span>
            ) : level === "ok" ? (
              `${item.available} available`
            ) : (
              "All taken for now"
            )}
            {item.consumable && " · Yours to keep"}
          </p>
          {canRequest &&
            level !== "out" &&
            (quantity === 0 ? (
              <button
                type="button"
                onClick={() => onChange(item, 1)}
                className="h-11 rounded-full border border-ink/15 px-5 text-sm font-light text-ink transition-colors hover:bg-surface-2 active:scale-[0.98]"
              >
                Add
              </button>
            ) : (
              <QuantityStepper
                name={item.name}
                quantity={quantity}
                max={item.available}
                onChange={(q) => onChange(item, q)}
              />
            ))}
        </div>
      </div>
    </article>
  );
});
