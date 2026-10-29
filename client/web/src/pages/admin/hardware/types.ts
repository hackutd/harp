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
}

export interface HardwareLine {
  item_id: string;
  quantity: number;
}

export interface CheckoutPayload {
  items: HardwareLine[];
  license_collected: boolean;
  license_user_id: string;
  license_slot: string;
  notes: string;
}

export interface ReturnPayload {
  items: HardwareLine[];
  license_returned: boolean;
  close: boolean;
  notes: string;
}

/**
 * How a request action ended: done, or refused because the request moved on
 * under the dialog (so the dialog should close), or refused for a reason the
 * desk can fix in place (stock, input).
 */
export type HardwareActionResult = "done" | "moved" | "failed";
