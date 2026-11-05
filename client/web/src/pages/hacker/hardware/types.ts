import type { HardwareItem, HardwareRequest } from "@/shared/lib/hardware";
import type { ApplicationSchemaField } from "@/types";

export interface HardwarePageData {
  items: HardwareItem[];
  requests: HardwareRequest[];
  schema: ApplicationSchemaField[];
  /** Both have to hold before a request can be filed. */
  requests_open: boolean;
  checked_in: boolean;
  /** Pending or approved requests a team can have at once. */
  max_open_requests: number;
}

export interface CreateHardwareRequestPayload {
  items: { item_id: string; quantity: number }[];
  responses: Record<string, unknown>;
}

/** Item id to how many the team wants. */
export type Cart = Record<string, number>;
