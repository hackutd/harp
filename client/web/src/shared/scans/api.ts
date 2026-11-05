import { getRequest, postRequest } from "@/shared/lib/api";
import type { ScannedPersonCode } from "@/shared/lib/connect-code";
import type { ApiResponse } from "@/types";

import type { Scan, ScanStatsResponse, ScanTypesResponse } from "./types";

// Staff scanner endpoints, shared by the admin scans page and the mobile
// scanner tab that renders on the hacker scan page for admins.

export async function fetchScanTypes(
  signal?: AbortSignal,
): Promise<ApiResponse<ScanTypesResponse>> {
  return getRequest<ScanTypesResponse>(
    "/admin/scans/types",
    "scan types",
    signal,
  );
}

export async function fetchScanStats(
  signal?: AbortSignal,
): Promise<ApiResponse<ScanStatsResponse>> {
  return getRequest<ScanStatsResponse>(
    "/admin/scans/stats",
    "scan stats",
    signal,
  );
}

export async function createScan(
  code: ScannedPersonCode,
  scanType: string,
  signal?: AbortSignal,
): Promise<ApiResponse<Scan>> {
  return postRequest<Scan>(
    "/admin/scans",
    { ...code, scan_type: scanType },
    "scan",
    signal,
  );
}
