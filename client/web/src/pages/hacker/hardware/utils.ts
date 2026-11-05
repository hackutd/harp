import {
  type HardwareItem,
  type HardwareRequest,
  hardwareStage,
  memberName,
  STAGE_LABELS,
} from "@/shared/lib/hardware";
import {
  isActivePrint,
  PRINT_STATUS_LABELS,
  type PrintJob,
} from "@/shared/lib/prints";

import type { Cart, HardwarePageData } from "./types";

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

/**
 * What a refresh did to the cart, for a toast: items that ran out and were
 * dropped, and items cut back to what's left. Null when nothing changed.
 */
export function describeCartChanges(
  before: Cart,
  after: Cart,
  items: HardwareItem[],
): string | null {
  const byId = new Map(items.map((i) => [i.id, i]));
  const dropped: string[] = [];
  const trimmed: string[] = [];
  for (const [id, quantity] of Object.entries(before)) {
    const left = after[id] ?? 0;
    if (left === quantity) continue;
    const name = byId.get(id)?.name ?? "An item";
    if (left === 0) dropped.push(name);
    else trimmed.push(`${name} (only ${left} left)`);
  }
  const parts: string[] = [];
  if (dropped.length > 0) {
    parts.push(
      `${dropped.join(", ")} ${dropped.length === 1 ? "is" : "are"} out of stock and left your cart.`,
    );
  }
  if (trimmed.length > 0) {
    parts.push(`Your cart was trimmed: ${trimmed.join(", ")}.`);
  }
  return parts.length > 0 ? parts.join(" ") : null;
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

/**
 * Requests that count toward the open-request cap: pending or approved,
 * lapsed holds included, the same count the server checks on submit.
 */
export function isOpenRequest(req: HardwareRequest): boolean {
  return req.status === "pending" || req.status === "approved";
}

/** A hardware request or a print, in one list of what the team has going. */
export type DeskEntry =
  | { kind: "hardware"; request: HardwareRequest }
  | { kind: "print"; job: PrintJob };

export function entryId(entry: DeskEntry): string {
  return entry.kind === "hardware" ? entry.request.id : entry.job.id;
}

function entryTime(entry: DeskEntry): number {
  return Date.parse(
    entry.kind === "hardware" ? entry.request.created_at : entry.job.created_at,
  );
}

// Lower comes first: whatever is waiting on the team, then the rest.
function entryRank(entry: DeskEntry, now: number): number {
  if (entry.kind === "hardware") {
    const stage = hardwareStage(entry.request, now);
    return stage === "held" ? 0 : stage === "expired" ? 3 : 4;
  }
  return entry.job.status === "ready"
    ? 1
    : entry.job.status === "changes_requested"
      ? 2
      : 4;
}

function toEntries(requests: HardwareRequest[], jobs: PrintJob[]): DeskEntry[] {
  return [
    ...requests.map((request): DeskEntry => ({ kind: "hardware", request })),
    ...jobs.map((job): DeskEntry => ({ kind: "print", job })),
  ];
}

function isActiveEntry(entry: DeskEntry): boolean {
  return entry.kind === "hardware"
    ? isActiveRequest(entry.request)
    : isActivePrint(entry.job);
}

/** Everything still in motion, what's waiting on the team first. */
export function activeEntries(
  requests: HardwareRequest[],
  jobs: PrintJob[],
  now: number = Date.now(),
): DeskEntry[] {
  return toEntries(requests, jobs)
    .filter(isActiveEntry)
    .sort(
      (a, b) =>
        entryRank(a, now) - entryRank(b, now) || entryTime(b) - entryTime(a),
    );
}

/** Everything finished, newest first. */
export function pastEntries(
  requests: HardwareRequest[],
  jobs: PrintJob[],
): DeskEntry[] {
  return toEntries(requests, jobs)
    .filter((e) => !isActiveEntry(e))
    .sort((a, b) => entryTime(b) - entryTime(a));
}

/** The teammates on the newest request or print, without you. */
export function lastTeam(
  requests: HardwareRequest[],
  jobs: PrintJob[],
  userEmail: string,
): string[] {
  const newest = toEntries(requests, jobs).sort(
    (a, b) => entryTime(b) - entryTime(a),
  )[0];
  if (!newest) return [];
  const members =
    newest.kind === "hardware" ? newest.request.members : newest.job.members;
  const me = userEmail.toLowerCase();
  return members.map((m) => m.email.toLowerCase()).filter((e) => e !== me);
}

/** Where an entry stands, for the requests page's groups and filter. */
export type EntryPhase = "action" | "active" | "done";

export const PHASE_LABELS: Record<EntryPhase, string> = {
  action: "Needs you",
  active: "In progress",
  done: "Done",
};

export function entryPhase(
  entry: DeskEntry,
  now: number = Date.now(),
): EntryPhase {
  if (!isActiveEntry(entry)) return "done";
  return entryRank(entry, now) < 4 ? "action" : "active";
}

/** Whether an entry matches a search over what's in it, its team and its status. */
export function matchesEntry(
  entry: DeskEntry,
  query: string,
  now: number = Date.now(),
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const texts =
    entry.kind === "hardware"
      ? [
          "hardware",
          STAGE_LABELS[hardwareStage(entry.request, now)],
          ...entry.request.lines.map((l) => l.name),
        ]
      : [
          "3d print",
          PRINT_STATUS_LABELS[entry.job.status],
          entry.job.file_name,
        ];
  const members =
    entry.kind === "hardware" ? entry.request.members : entry.job.members;
  for (const m of members) texts.push(m.email, memberName(m));
  return texts.some((t) => t.toLowerCase().includes(q));
}

/** The first item's name and how many more, for a request's title. */
export function requestTitle(req: HardwareRequest): string {
  const [first, ...rest] = req.lines;
  if (!first) return "Hardware request";
  return rest.length > 0 ? `${first.name} +${rest.length} more` : first.name;
}

/** The file's name and copies, for a print's title. */
export function printTitle(job: PrintJob): string {
  return job.copies > 1 ? `${job.file_name} × ${job.copies}` : job.file_name;
}

/** Why the team can't request hardware right now, or null when they can. */
export function hardwareBlockedReason(
  data: HardwarePageData | null,
): string | null {
  if (!data) return null;
  if (!data.requests_open) {
    return "Hardware requests open during hacking. You can look around in the meantime.";
  }
  if (!data.checked_in) return "Check in at the event to request hardware.";
  return null;
}

/** Set once the team is on the most open requests allowed. */
export function hardwareLimitReason(
  data: HardwarePageData | null,
): string | null {
  // The same count the server checks on submit, lapsed holds included.
  if (
    !data ||
    data.requests.filter(isOpenRequest).length < data.max_open_requests
  ) {
    return null;
  }
  return `You're on ${data.max_open_requests} requests waiting on the desk, the most at once. Cancel one or wait for a decision.`;
}
