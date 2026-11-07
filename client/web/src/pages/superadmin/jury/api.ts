import { getRequest, postRequest } from "@/shared/lib/api";
import type { ApiResponse } from "@/types";

export interface JuryTable {
  table: string;
  email: string;
  name: string;
  project: string;
  devpost_url: string;
}

export interface JuryReport {
  tables: number;
  people: number;
  /** People with a Harp account, who see their table on their home page. */
  matched: number;
  /** Rows whose email has no Harp account. They are still emailed. */
  unmatched: JuryTable[];
}

export interface JuryImportResult {
  report: JuryReport;
  /** People whose table is new or changed: emailed, and notified on Harp. */
  to_notify: number;
  removed: number;
  /** The send on the Emails page; empty on a dry run. */
  send_id: string;
}

export function fetchJury(
  signal?: AbortSignal,
): Promise<ApiResponse<{ report: JuryReport }>> {
  return getRequest("/superadmin/jury", "judging tables", signal);
}

export function importJury(
  csv: string,
  dryRun: boolean,
): Promise<ApiResponse<JuryImportResult>> {
  return postRequest(
    "/superadmin/jury/import",
    { csv, dry_run: dryRun },
    "judging tables",
  );
}
