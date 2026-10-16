import { postRequest, putRequest } from "@/shared/lib/api";
import type {
  ScanStatsResponse,
  ScanType,
  ScanTypesResponse,
} from "@/shared/scans/types";
import type { ApiResponse } from "@/types";

export async function rebalanceScanStats(
  signal?: AbortSignal,
): Promise<ApiResponse<ScanStatsResponse>> {
  return postRequest<ScanStatsResponse>(
    "/admin/scans/rebalance-stats",
    undefined,
    "scan stats",
    signal,
  );
}

export async function saveScanTypes(
  scanTypes: ScanType[],
): Promise<ApiResponse<ScanTypesResponse>> {
  return putRequest<ScanTypesResponse>(
    "/superadmin/settings/scan-types",
    { scan_types: scanTypes },
    "scan types",
  );
}
