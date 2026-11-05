import {
  deleteRequest,
  getRequest,
  postRequest,
  putRequest,
} from "@/shared/lib/api";
import type { PrintBed, Printer, PrintJob } from "@/shared/lib/prints";
import type { ApiResponse, ApplicationSchemaField } from "@/types";

import type {
  PrintAction,
  PrintActionInput,
  PrinterPayload,
  PrintFilter,
  PrintJobList,
} from "./types";

export async function fetchPrintJobs(
  status: PrintFilter,
  q: string,
  signal?: AbortSignal,
): Promise<ApiResponse<PrintJobList>> {
  const qs = new URLSearchParams({ status });
  if (q.trim()) qs.set("q", q.trim());
  return getRequest(`/admin/prints?${qs}`, "3D prints", signal);
}

export async function actOnPrint(
  id: string,
  action: PrintAction,
  input: PrintActionInput,
): Promise<ApiResponse<{ job: PrintJob }>> {
  return postRequest(
    `/admin/prints/${id}/${action}`,
    // The team's notification says when it'll be done, in the desk's time.
    { ...input, utc_offset_minutes: -new Date().getTimezoneOffset() },
    "3D print",
  );
}

/**
 * The STL itself, for the preview and the download link. The version makes
 * the URL one the browser can cache for good: a fix is a new version.
 */
export function printFilePath(job: PrintJob): string {
  return `/admin/prints/${job.id}/file?v=${job.file_version}`;
}

export async function createPrinter(
  payload: PrinterPayload,
): Promise<ApiResponse<{ printer: Printer }>> {
  return postRequest("/admin/printers", payload, "printer");
}

export async function updatePrinter(
  id: string,
  payload: PrinterPayload,
): Promise<ApiResponse<{ printer: Printer }>> {
  return putRequest(`/admin/printers/${id}`, payload, "printer");
}

export async function deletePrinter(id: string): Promise<ApiResponse<null>> {
  return deleteRequest(`/admin/printers/${id}`, "printer");
}

export async function fetchPrintRequestSchema(
  signal?: AbortSignal,
): Promise<ApiResponse<{ fields: ApplicationSchemaField[] }>> {
  return getRequest(
    "/superadmin/settings/print-request-schema",
    "3D print form",
    signal,
  );
}

export async function savePrintRequestSchema(
  fields: ApplicationSchemaField[],
): Promise<ApiResponse<{ fields: ApplicationSchemaField[] }>> {
  return putRequest(
    "/superadmin/settings/print-request-schema",
    { fields },
    "3D print form",
  );
}

export async function setPrintRequestsOpen(
  enabled: boolean,
): Promise<ApiResponse<{ enabled: boolean }>> {
  return putRequest(
    "/superadmin/settings/print-requests-enabled",
    { enabled },
    "3D prints",
  );
}

export async function savePrintBedSize(
  bed: PrintBed,
): Promise<ApiResponse<PrintBed>> {
  return putRequest("/superadmin/settings/print-bed-size", bed, "bed size");
}
