import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { useUserStore } from "@/shared/stores";

import type { Cart, HardwarePageData } from "./types";
import { describeCartChanges, pruneCart } from "./utils";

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

/**
 * The hardware cart, shared by every hardware page through session storage.
 * Pass trimCart to useHardwareDesk: fresh stock drops what ran out, and says so.
 */
export function useCart() {
  const userId = useUserStore((s) => s.user?.id ?? "");
  const cartKey = `harp:hardware-cart:${userId}`;
  const [cart, setCart] = useState<Cart>(() => readCart(cartKey));
  useEffect(() => {
    try {
      sessionStorage.setItem(cartKey, JSON.stringify(cart));
    } catch {
      // Storage blocked: the cart still works until the tab closes.
    }
  }, [cartKey, cart]);
  const trimCart = useCallback((page: HardwarePageData) => {
    setCart((c) => {
      const pruned = pruneCart(c, page.items);
      const change = describeCartChanges(c, pruned, page.items);
      if (change) toast.info(change);
      return pruned;
    });
  }, []);
  return { cart, setCart, trimCart };
}
