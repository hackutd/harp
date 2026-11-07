import type { HardwareRequest } from "@/shared/lib/hardware";
import type { ApplicationSchemaField } from "@/types";

export type HardwareFilter =
  | "pending"
  | "held"
  | "expired"
  | "out"
  | "closed"
  | "all";

export interface HardwareRequestCounts {
  pending: number;
  held: number;
  expired: number;
  out: number;
  closed: number;
}

export interface HardwareRequestList {
  requests: HardwareRequest[];
  counts: HardwareRequestCounts;
  schema: ApplicationSchemaField[];
  requests_open: boolean;
}

export interface HardwareItemPayload {
  name: string;
  category: string;
  description: string;
  part_number: string;
  quantity: number;
  consumable: boolean;
  hidden: boolean;
  requires_team_licenses: boolean;
}

export interface HardwareLine {
  item_id: string;
  quantity: number;
}

export interface CheckoutPayload {
  items: HardwareLine[];
  /** The usual single license; left out when team_licenses is sent. */
  license_collected?: boolean;
  license_user_id?: string;
  license_slot?: string;
  /** Every teammate's license, for hardware that needs them all. */
  team_licenses?: { user_id: string; slot: string }[];
  notes: string;
}

export interface ReturnPayload {
  items: HardwareLine[];
  license_returned: boolean;
  /** Teammates whose own license was handed back. */
  team_licenses_returned?: string[];
  close: boolean;
  notes: string;
}

/**
 * How a request action ended: done, or refused because the request moved on
 * under the dialog (so the dialog should close), or refused for a reason the
 * desk can fix in place (stock, input).
 */
export type HardwareActionResult = "done" | "moved" | "failed";
