import { create } from "zustand";

import { errorAlert } from "@/shared/lib/api";

import { claimCode, type CodePool, fetchCodes, requestCode } from "./api";

interface CodesState {
  pools: CodePool[];
  /** Read-only super admin preview; claims and requests are blocked. */
  preview: boolean;
  /** Whether codes can be claimed or requested yet. */
  open: boolean;
  /** The sponsor whose claim or request is in flight. */
  busyId: string | null;
  load: (signal?: AbortSignal) => Promise<void>;
  claim: (sponsorId: string) => Promise<void>;
  request: (
    sponsorId: string,
    responses: Record<string, unknown>,
  ) => Promise<boolean>;
}

// Shared by the dashboard's code cards and the profile's team card.
export const useCodesStore = create<CodesState>((set, get) => ({
  pools: [],
  preview: false,
  open: false,
  busyId: null,

  load: async (signal) => {
    const res = await fetchCodes(signal);
    if (signal?.aborted) return;
    if (res.status === 200 && res.data) {
      set({
        pools: res.data.pools,
        preview: res.data.preview,
        open: res.data.open,
      });
    }
  },

  claim: async (sponsorId) => {
    if (get().preview || !get().open) return;
    set({ busyId: sponsorId });
    const res = await claimCode(sponsorId);
    set({ busyId: null });
    if (res.status === 200 && res.data) {
      set({ pools: res.data.pools });
      return;
    }
    errorAlert(res);
    // A 409 means the last code just went, a 403 that codes just closed;
    // reload so the card says so.
    if (res.status === 409 || res.status === 403) await get().load();
  },

  request: async (sponsorId, responses) => {
    if (get().preview || !get().open) return false;
    set({ busyId: sponsorId });
    const res = await requestCode(sponsorId, responses);
    set({ busyId: null });
    if (res.status === 201 && res.data) {
      set({ pools: res.data.pools });
      return true;
    }
    errorAlert(res);
    // A 409 means the team already holds a code or has a request in, or the
    // last code went, and a 403 that codes just closed; reload so the card
    // says so.
    if (res.status === 409 || res.status === 403) await get().load();
    return false;
  },
}));
