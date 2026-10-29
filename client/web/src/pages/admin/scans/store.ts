import { toast } from "sonner";
import { create } from "zustand";

import { errorAlert } from "@/shared/lib/api";
import { scannedPersonCode } from "@/shared/lib/connect-code";
import {
  createScan as apiCreateScan,
  fetchScanStats,
  fetchScanTypes,
} from "@/shared/scans/api";
import type { ScanResult, ScanStat, ScanType } from "@/shared/scans/types";
import { toScanResult, unsentScanResult } from "@/shared/scans/utils";

import {
  rebalanceScanStats as apiRebalanceScanStats,
  saveScanTypes as apiSaveScanTypes,
} from "./api";

interface ScansState {
  scanTypes: ScanType[];
  stats: ScanStat[];
  typesLoading: boolean;
  statsLoading: boolean;
  scanning: boolean;
  saving: boolean;
  rebalancing: boolean;
  activeScanType: ScanType | null;
  lastScanResult: ScanResult | null;

  fetchTypes: (signal?: AbortSignal) => Promise<void>;
  fetchStats: (signal?: AbortSignal) => Promise<void>;
  /** Scans a decoded QR's text for the active scan type. */
  performScan: (text: string) => Promise<void>;
  rebalanceStats: () => Promise<void>;
  saveScanTypes: (
    scanTypes: ScanType[],
  ) => Promise<{ success: boolean; error?: string }>;
  setActiveScanType: (scanType: ScanType | null) => void;
  clearLastResult: () => void;
}

export const useScansStore = create<ScansState>((set, get) => ({
  scanTypes: [],
  stats: [],
  typesLoading: false,
  statsLoading: false,
  scanning: false,
  saving: false,
  rebalancing: false,
  activeScanType: null,
  lastScanResult: null,

  fetchTypes: async (signal?: AbortSignal) => {
    set({ typesLoading: true });

    const res = await fetchScanTypes(signal);

    if (signal?.aborted) return;

    if (res.status === 200 && res.data) {
      set({ scanTypes: res.data.scan_types, typesLoading: false });
    } else {
      set({ scanTypes: [], typesLoading: false });
    }
  },

  fetchStats: async (signal?: AbortSignal) => {
    set({ statsLoading: true });

    const res = await fetchScanStats(signal);

    if (signal?.aborted) return;

    if (res.status === 200 && res.data) {
      set({ stats: res.data.stats, statsLoading: false });
    } else {
      set({ stats: [], statsLoading: false });
    }
  },

  performScan: async (text: string) => {
    const { activeScanType, scanning } = get();
    if (!activeScanType || scanning) return;

    const unsent = unsentScanResult(text);
    if (unsent) {
      set({ lastScanResult: unsent });
      return;
    }

    set({ scanning: true, lastScanResult: null });

    const res = await apiCreateScan(
      scannedPersonCode(text),
      activeScanType.name,
    );

    const result = toScanResult(res, activeScanType);
    set({ scanning: false, lastScanResult: result });
    if (result.success) {
      // Refresh stats after successful scan
      get().fetchStats();
    } else if (res.status === 400) {
      // The type may have been turned off mid-shift: reload, and leave it if so.
      await get().fetchTypes();
      const { scanTypes, activeScanType: current } = get();
      const stillActive = scanTypes.some(
        (st) => st.name === activeScanType.name && st.is_active,
      );
      if (!stillActive && current?.name === activeScanType.name) {
        set({ activeScanType: null, lastScanResult: null });
        toast.error(result.message);
      }
    }
  },

  rebalanceStats: async () => {
    if (get().rebalancing) return;

    set({ rebalancing: true });

    const res = await apiRebalanceScanStats();

    if (res.status === 200 && res.data) {
      set({ stats: res.data.stats, rebalancing: false });
      toast.success("Scan counts rebalanced");
    } else {
      set({ rebalancing: false });
      errorAlert(res, "Failed to rebalance scan counts");
    }
  },

  saveScanTypes: async (scanTypes: ScanType[]) => {
    set({ saving: true });
    const res = await apiSaveScanTypes(scanTypes);
    if (res.status === 200 && res.data) {
      set({ scanTypes: res.data.scan_types, saving: false });
      get().fetchStats();
      return { success: true };
    }
    set({ saving: false });
    return { success: false, error: res.error || "Failed to save scan types" };
  },

  setActiveScanType: (scanType: ScanType | null) => {
    set({ activeScanType: scanType, lastScanResult: null });
  },

  clearLastResult: () => {
    set({ lastScanResult: null });
  },
}));
