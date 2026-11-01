import type { PrintBed, Printer, PrintJob } from "@/shared/lib/prints";
import type { ApplicationSchemaField } from "@/types";

export type PrintFilter =
  | "review"
  | "changes"
  | "queue"
  | "printing"
  | "ready"
  | "done"
  | "all";

export type PrintJobCounts = Record<Exclude<PrintFilter, "all">, number>;

export interface PrintJobList {
  jobs: PrintJob[];
  counts: PrintJobCounts;
  /** Every job on a printer, whatever the tab, for the board. */
  printing: PrintJob[];
  printers: Printer[];
  schema: ApplicationSchemaField[];
  requests_open: boolean;
  bed: PrintBed;
}

export type PrintAction =
  | "approve"
  | "changes"
  | "reject"
  | "start"
  | "retry"
  | "done"
  | "pickup";

export interface PrintActionInput {
  message?: string;
  printer_id?: string;
  est_minutes?: number;
}

export interface PrinterPayload {
  name: string;
  offline: boolean;
  display_order: number;
}

/**
 * How an action ended: done, refused because the job moved on under the
 * desk (another organizer got there first), or refused for a reason the desk
 * can fix in place.
 */
export type PrintActionResult = "done" | "moved" | "failed";
