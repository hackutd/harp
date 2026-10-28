import { toast } from "sonner";
import { create } from "zustand";

import { scannedPersonCode } from "@/shared/lib/connect-code";
import {
  createScan as apiCreateScan,
  fetchScanStats,
  fetchScanTypes,
} from "@/shared/scans/api";
import type { ScanResult, ScanStat, ScanType } from "@/shared/scans/types";
import { toScanResult, unsentScanResult } from "@/shared/scans/utils";

interface ScannerState {
  scanTypes: ScanType[];
  stats: ScanStat[];
  loading: boolean;
  scanning: boolean;
  activeScanType: ScanType | null;
  lastScanResult: ScanResult | null;

  fetchScannerData: (signal?: AbortSignal) => Promise<void>;
  /** Scans a decoded QR's text for the active scan type. */
  performScan: (text: string) => Promise<void>;
  setActiveScanType: (scanType: ScanType | null) => void;
  clearLastResult: () => void;
}

export const useScannerStore = create<ScannerState>((set, get) => ({
  scanTypes: [],
  stats: [],
  loading: false,
  scanning: false,
  activeScanType: null,
  lastScanResult: null,

  fetchScannerData: async (signal?: AbortSignal) => {
    set({ loading: true });

    const [typesRes, statsRes] = await Promise.all([
      fetchScanTypes(signal),
      fetchScanStats(signal),
    ]);

    if (signal?.aborted) return;

    set({
      scanTypes:
        typesRes.status === 200 && typesRes.data
          ? typesRes.data.scan_types
          : [],
      stats:
        statsRes.status === 200 && statsRes.data ? statsRes.data.stats : [],
      loading: false,
    });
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
      // Refresh counts after a successful scan
      const statsRes = await fetchScanStats();
      if (statsRes.status === 200 && statsRes.data) {
        set({ stats: statsRes.data.stats });
      }
    } else if (res.status === 400) {
      // The type may have been turned off mid-shift: reload, and leave it if so.
      await get().fetchScannerData();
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

  setActiveScanType: (scanType: ScanType | null) => {
    set({ activeScanType: scanType, lastScanResult: null });
  },

  clearLastResult: () => {
    set({ lastScanResult: null });
  },
}));
