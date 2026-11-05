import { create } from "zustand";

import { fetchSponsors } from "@/pages/admin/sponsors/api";
import type { Sponsor } from "@/pages/admin/sponsors/types";
import { errorAlert } from "@/shared/lib/api";

import { type CodePool, fetchCodePools } from "./api";

interface CodesAdminState {
  pools: CodePool[];
  /** For picking a new pool's sponsor. */
  sponsors: Sponsor[];
  loading: boolean;
  load: (signal?: AbortSignal) => Promise<void>;
}

export const useCodesAdminStore = create<CodesAdminState>((set) => ({
  pools: [],
  sponsors: [],
  loading: true,
  load: async (signal) => {
    const [poolsRes, sponsorsRes] = await Promise.all([
      fetchCodePools(signal),
      fetchSponsors(signal),
    ]);
    if (signal?.aborted) return;
    set({ loading: false });
    if (poolsRes.status === 200 && poolsRes.data) {
      set({ pools: poolsRes.data.pools });
    } else {
      errorAlert(poolsRes);
    }
    if (sponsorsRes.status === 200 && sponsorsRes.data) {
      set({ sponsors: sponsorsRes.data.sponsors });
    }
  },
}));
