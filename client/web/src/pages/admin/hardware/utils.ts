import { BADGE_COLORS } from "@/shared/lib/badge-colors";
import type {
  HardwareItem,
  HardwareRequest,
  HardwareRequestLine,
  HardwareStage,
} from "@/shared/lib/hardware";

export const STAGE_BADGES: Record<HardwareStage, string> = {
  pending: BADGE_COLORS.blue,
  held: BADGE_COLORS.green,
  expired: BADGE_COLORS.orange,
  out: BADGE_COLORS.purple,
  returned: BADGE_COLORS.neutral,
  rejected: BADGE_COLORS.red,
  cancelled: BADGE_COLORS.neutral,
};

/**
 * What this request could take of an item: what's free, plus what its own
 * live hold already reserves (re-approving or checking out replaces it).
 */
export function availableFor(
  item: HardwareItem | undefined,
  req: HardwareRequest,
): number {
  if (!item) return 0;
  const own =
    req.status === "approved" && !req.expired
      ? (req.lines.find((l) => l.item_id === item.id)?.approved ?? 0)
      : 0;
  return item.available + own;
}

/** Lent units not back yet. Consumables aren't expected back. */
export function outstanding(line: HardwareRequestLine): number {
  return line.consumable ? 0 : line.checked_out - line.returned;
}

/** Starting quantities for an approval: what was asked, capped by stock. */
export function defaultApproval(
  req: HardwareRequest,
  items: HardwareItem[],
): Record<string, number> {
  const byId = new Map(items.map((i) => [i.id, i]));
  const result: Record<string, number> = {};
  for (const line of req.lines) {
    if (line.requested === 0) continue;
    const start = req.status === "approved" ? line.approved : line.requested;
    result[line.item_id] = Math.min(
      start,
      availableFor(byId.get(line.item_id), req),
    );
  }
  return result;
}

/** Starting quantities for a checkout: what was approved. */
export function defaultCheckout(req: HardwareRequest): Record<string, number> {
  const result: Record<string, number> = {};
  for (const line of req.lines) {
    if (line.approved > 0) result[line.item_id] = line.approved;
  }
  return result;
}

export interface InventorySummary {
  items: number;
  units: number;
  available: number;
  held: number;
  out: number;
}

export function summarizeInventory(items: HardwareItem[]): InventorySummary {
  return items.reduce(
    (sum, i) => ({
      items: sum.items + 1,
      units: sum.units + i.quantity,
      available: sum.available + i.available,
      held: sum.held + i.held,
      out: sum.out + i.out,
    }),
    { items: 0, units: 0, available: 0, held: 0, out: 0 },
  );
}

/** Units already spoken for, which a lower total would leave negative. */
export function committed(item: HardwareItem): number {
  return item.held + item.out + item.given + item.missing;
}

export function formatAnswer(value: unknown): string {
  if (value === true) return "Yes";
  if (value === false) return "No";
  if (Array.isArray(value)) return value.join(", ");
  if (value === null || value === undefined || value === "") return "—";
  return String(value);
}
