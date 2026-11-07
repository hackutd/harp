import {
  IconCircuitResistor,
  IconCpu,
  IconCpu2,
  IconDeviceDesktop,
  IconDeviceVisionPro,
  IconEngine,
  IconPackage,
  IconPlug,
  IconPrinter,
  IconRobot,
  IconTemperature,
  IconTools,
  type TablerIcon,
} from "@tabler/icons-react";

// Types and helpers for hardware lending, shared by the hacker page and the
// admin desk. Field names match the API (snake_case).

export interface HardwareItem {
  id: string;
  name: string;
  category: string;
  description: string;
  part_number: string;
  quantity: number;
  consumable: boolean;
  hidden: boolean;
  /** Lent only against every teammate's driver's license. */
  requires_team_licenses: boolean;
  /** Approved for a team that hasn't picked it up yet. */
  held: number;
  /** Lent out and not back yet. */
  out: number;
  /** Consumables handed out. */
  given: number;
  /** Lent on a request closed without it coming back. */
  missing: number;
  available: number;
  photo_url: string;
  created_at: string;
  updated_at: string;
}

export type HardwareRequestStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "cancelled"
  | "checked_out"
  | "returned";

export interface HardwareRequestMember {
  user_id: string;
  email: string;
  first_name: string | null;
  last_name: string | null;
  checked_in: boolean;
  /**
   * Their own license, held on a checkout that needed the whole team's;
   * null on the usual one-license checkout. Hardware requests only, not
   * team members.
   */
  license_collected_at?: string | null;
  /** Organizers only: where the desk keeps it. */
  license_slot?: string;
  license_returned_at?: string | null;
  /** Organizers only, to match a face to the license. */
  photo_url?: string;
}

export interface HardwareRequestLine {
  item_id: string;
  name: string;
  consumable: boolean;
  requires_team_licenses: boolean;
  requested: number;
  approved: number;
  checked_out: number;
  returned: number;
}

export interface HardwareRequest {
  id: string;
  requester_id: string | null;
  team_id: string | null;
  team_name: string | null;
  status: HardwareRequestStatus;
  /** Approved, but the pickup window has passed. */
  expired: boolean;
  responses: Record<string, unknown>;
  decided_by_email?: string;
  decided_at: string | null;
  pickup_by: string | null;
  decision_note: string;
  checked_out_by_email?: string;
  checked_out_at: string | null;
  license_user_id?: string;
  license_slot?: string;
  checkout_notes?: string;
  returned_at: string | null;
  license_returned_at?: string;
  return_notes?: string;
  created_at: string;
  updated_at: string;
  members: HardwareRequestMember[];
  lines: HardwareRequestLine[];
}

/** Where a request is, with an approval split by whether its hold lapsed. */
export type HardwareStage =
  | "pending"
  | "held"
  | "expired"
  | "out"
  | "returned"
  | "rejected"
  | "cancelled";

/**
 * Where a request is. `now` lets a card that has sat open flip to expired on
 * its own once pickup_by passes, ahead of the server saying so.
 */
export function hardwareStage(
  req: HardwareRequest,
  now?: number,
): HardwareStage {
  switch (req.status) {
    case "approved": {
      const lapsed =
        req.expired ||
        (now !== undefined &&
          req.pickup_by !== null &&
          new Date(req.pickup_by).getTime() <= now);
      return lapsed ? "expired" : "held";
    }
    case "checked_out":
      return "out";
    default:
      return req.status;
  }
}

export const STAGE_LABELS: Record<HardwareStage, string> = {
  pending: "Pending",
  held: "Ready to pick up",
  expired: "Hold expired",
  out: "Checked out",
  returned: "Returned",
  rejected: "Not approved",
  cancelled: "Cancelled",
};

/** One line on where a request is, for compact lists. */
export function hardwareStatusLine(
  req: HardwareRequest,
  now: number = Date.now(),
): string {
  const stage = hardwareStage(req, now);
  if (stage === "held" && req.pickup_by) {
    const minutes = minutesUntil(req.pickup_by, now);
    return `Ready to pick up · ${minutes} ${minutes === 1 ? "minute" : "minutes"} left`;
  }
  if (stage === "out") return "Checked out · return after judging";
  return STAGE_LABELS[stage];
}

// Matched against the lowercased category, first hit wins, so an organizer's
// own category names still get a sensible picture.
const CATEGORY_ICONS: [string[], TablerIcon][] = [
  [["microcontroller", "arduino", "esp", "launchpad"], IconCpu],
  [["single-board", "computer", "raspberry", "pi"], IconCpu2],
  [["sensor", "camera"], IconTemperature],
  [["display", "screen", "oled"], IconDeviceDesktop],
  [["motor", "actuator", "servo"], IconEngine],
  [["robot", "car", "chassis"], IconRobot],
  [["prototyp", "breadboard", "component"], IconCircuitResistor],
  [["cable", "power", "battery", "charger"], IconPlug],
  [["tool", "solder", "meter"], IconTools],
  [["3d", "print", "filament"], IconPrinter],
  [["vr", "virtual", "quest", "headset"], IconDeviceVisionPro],
];

export function categoryIcon(category: string): TablerIcon {
  const c = category.toLowerCase();
  return (
    CATEGORY_ICONS.find(([words]) => words.some((w) => c.includes(w)))?.[1] ??
    IconPackage
  );
}

export const UNCATEGORIZED = "Other";

/** Items grouped by category in the order they arrive, uncategorized last. */
export function groupByCategory<T extends { category: string }>(
  items: T[],
): [string, T[]][] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = item.category.trim() || UNCATEGORIZED;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  const other = groups.get(UNCATEGORIZED);
  groups.delete(UNCATEGORIZED);
  const ordered = [...groups.entries()];
  if (other) ordered.push([UNCATEGORIZED, other]);
  return ordered;
}

export function memberName(m: HardwareRequestMember): string {
  const name = [m.first_name, m.last_name].filter(Boolean).join(" ").trim();
  return name || m.email;
}

/** How a desk names the team behind a request: its name, else its first member. */
export function teamLabel(r: {
  team_name: string | null;
  members: HardwareRequestMember[];
}): string {
  return r.team_name || (r.members[0] ? memberName(r.members[0]) : "Team");
}

/** "3:42 PM" in the viewer's local time. */
export function formatClock(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
}

/** Minutes left until iso, never negative. */
export function minutesUntil(iso: string, now: number = Date.now()): number {
  return Math.max(0, Math.ceil((new Date(iso).getTime() - now) / 60_000));
}

/** The quantity that matters at a request's stage. */
export function lineQuantity(
  line: HardwareRequestLine,
  stage: HardwareStage,
): number {
  switch (stage) {
    case "held":
    case "expired":
      return line.approved;
    case "out":
    case "returned":
      return line.checked_out;
    default:
      return line.requested;
  }
}

/** "Sat 3:42 PM" in the viewer's local time, for a weekend-long event. */
export function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString("en-US", {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}
