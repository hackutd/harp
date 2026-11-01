import type { PrintBed, PrintJob } from "@/shared/lib/prints";
import type { ApplicationSchemaField } from "@/types";

export interface PrintsPageData {
  jobs: PrintJob[];
  schema: ApplicationSchemaField[];
  /** Both have to hold before a print can be sent. */
  requests_open: boolean;
  checked_in: boolean;
  max_team_size: number;
  max_active_jobs: number;
  max_copies: number;
  max_file_bytes: number;
  bed: PrintBed;
  printers: PrinterState[];
}

/** A printer as hackers see it: busy, free or down, never whose print. */
export interface PrinterState {
  id: string;
  name: string;
  status: "printing" | "idle" | "offline";
}

export interface CreatePrintJobPayload {
  file_path: string;
  file_name: string;
  copies: number;
  team_emails: string[];
  responses: Record<string, unknown>;
}
