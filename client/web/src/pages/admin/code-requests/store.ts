import { create } from "zustand";

import { errorAlert } from "@/shared/lib/api";

import {
  type CodeRequestFilter,
  type CodeRequestsResponse,
  fetchCodeRequests,
} from "./api";

interface CodeRequestsState {
  data: CodeRequestsResponse | null;
  loading: boolean;
  load: (
    filter: CodeRequestFilter,
    q: string,
    signal?: AbortSignal,
  ) => Promise<void>;
}

export const useCodeRequestsStore = create<CodeRequestsState>((set) => ({
  data: null,
  loading: true,
  load: async (filter, q, signal) => {
    const res = await fetchCodeRequests(filter, q, signal);
    if (signal?.aborted) return;
    if (res.status === 200 && res.data) {
      set({ data: res.data, loading: false });
      return;
    }
    set({ loading: false });
    if (res.status !== 0) errorAlert(res);
  },
}));
