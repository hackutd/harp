import { createElement } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { categoryIcon, type HardwareItem } from "@/shared/lib/hardware";

import { stockLevel } from "../utils";
import { CartControls, ItemPhoto } from "./ItemCard";

interface ItemDialogProps {
  item: HardwareItem | null;
  quantity: number;
  /** Why it can't go in the cart yet, if it can't. */
  blockedReason: string | null;
  onChange: (item: HardwareItem, quantity: number) => void;
  onClose: () => void;
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-ink/5 p-3">
      <dt className="text-xs font-light text-ink/55">{label}</dt>
      <dd className="mt-0.5 text-base text-ink">{value}</dd>
    </div>
  );
}

/** One item in full, opened from its card like a directory member. */
export function ItemDialog({
  item,
  quantity,
  blockedReason,
  onChange,
  onClose,
}: ItemDialogProps) {
  return (
    <Dialog open={item !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90svh] max-w-3xl overflow-y-auto rounded-xl p-5 sm:max-w-3xl sm:p-8">
        {item && (
          <>
            <DialogTitle className="sr-only">{item.name}</DialogTitle>
            <DialogDescription className="sr-only">
              Details for {item.name}
            </DialogDescription>

            {/* Photo on the left, everything about it on the right; stacked on phones. */}
            <div className="grid gap-6 md:grid-cols-[minmax(0,17rem)_minmax(0,1fr)] md:gap-8">
              {/* Important: .polaroid's own padding (no bottom) sits outside
                  Tailwind's layers and would otherwise win, leaving the photo
                  flush with the frame's bottom edge. */}
              <div className="polaroid mx-auto w-full max-w-64 pb-[0.6rem]! md:max-w-none">
                <ItemPhoto item={item} quantity={quantity} />
              </div>

              <div className="flex min-w-0 flex-col gap-5">
                <div>
                  <p className="flex items-center gap-1.5 text-sm font-light text-ink/65">
                    {createElement(categoryIcon(item.category), {
                      className: "size-4",
                      strokeWidth: 1.5,
                    })}
                    {item.category || "Other"}
                  </p>
                  <h2 className="mt-1 text-2xl font-light tracking-tight text-ink">
                    {item.name}
                  </h2>
                </div>

                {item.description && (
                  <p className="text-sm font-light whitespace-pre-line text-ink/85">
                    {item.description}
                  </p>
                )}

                <dl className="grid grid-cols-2 gap-2">
                  <Stat
                    label="Available now"
                    value={`${item.available} of ${item.quantity}`}
                  />
                  <Stat
                    label={item.consumable ? "Consumable" : "Borrowed"}
                    value={
                      item.consumable ? "Yours to keep" : "Return after judging"
                    }
                  />
                  {item.part_number && (
                    <Stat label="Part number" value={item.part_number} />
                  )}
                </dl>

                <div className="mt-auto">
                  {blockedReason ? (
                    <p className="text-sm font-light text-ink/65">
                      {blockedReason}
                    </p>
                  ) : stockLevel(item) === "out" ? (
                    <p className="text-sm font-light text-ink/65">
                      All taken for now. Check back as teams return hardware.
                    </p>
                  ) : (
                    <CartControls
                      item={item}
                      quantity={quantity}
                      onChange={onChange}
                      className="text-ink"
                    />
                  )}
                </div>
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
