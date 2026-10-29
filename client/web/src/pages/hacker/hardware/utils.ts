import type { HardwareItem, HardwareRequest } from "@/shared/lib/hardware";

import type { Cart } from "./types";

/**
 * Items in any of the picked categories (all when none are picked) that match
 * a search over name, description, category and part number.
 */
export function filterItems(
  items: HardwareItem[],
  query: string,
  categories: string[],
): HardwareItem[] {
  const q = query.trim().toLowerCase();
  return items.filter(
    (item) =>
      (categories.length === 0 || categories.includes(item.category)) &&
      (!q ||
        [item.name, item.description, item.category, item.part_number].some(
          (text) => text.toLowerCase().includes(q),
        )),
  );
}

export type StockLevel = "out" | "low" | "ok";

export function stockLevel(item: HardwareItem): StockLevel {
  if (item.available <= 0) return "out";
  return item.available <= 2 ? "low" : "ok";
}

export function cartCount(cart: Cart): number {
  return Object.values(cart).reduce((sum, n) => sum + n, 0);
}

/** Sets an item's quantity, kept between 0 and what's available. */
export function setCartQuantity(
  cart: Cart,
  item: HardwareItem,
  quantity: number,
): Cart {
  const next = { ...cart };
  const clamped = Math.max(0, Math.min(quantity, item.available));
  if (clamped === 0) delete next[item.id];
  else next[item.id] = clamped;
  return next;
}

/** Drops cart lines whose item has since run out or disappeared. */
export function pruneCart(cart: Cart, items: HardwareItem[]): Cart {
  const byId = new Map(items.map((i) => [i.id, i]));
  const next: Cart = {};
  for (const [id, quantity] of Object.entries(cart)) {
    const item = byId.get(id);
    if (item && item.available > 0) {
      next[id] = Math.min(quantity, item.available);
    }
  }
  return next;
}

/** Splits pasted teammate emails on commas, spaces and new lines. */
export function parseEmails(text: string): string[] {
  return [
    ...new Set(
      text
        .split(/[\s,;]+/)
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean),
    ),
  ];
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isEmail(text: string): boolean {
  return EMAIL.test(text);
}

/** Requests still in motion: worth showing above the catalog. */
export function isActiveRequest(req: HardwareRequest): boolean {
  return (
    req.status === "pending" ||
    req.status === "approved" ||
    req.status === "checked_out"
  );
}
