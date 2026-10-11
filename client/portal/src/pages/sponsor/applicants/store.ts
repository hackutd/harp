import { create } from "zustand";

import { fetchSponsorApplicants, fetchSponsorConfig } from "./api";
import { buildSponsorParams, EMPTY_QUERY } from "./filters";
import type {
  PageParams,
  SponsorApplicant,
  SponsorConfig,
  SponsorQuery,
} from "./types";

interface SponsorApplicantsState {
  config: SponsorConfig | null;
  configLoading: boolean;
  applicants: SponsorApplicant[];
  loading: boolean;
  error: string | null;
  nextCursor: string | null;
  prevCursor: string | null;
  query: SponsorQuery;
  fetchConfig: (signal?: AbortSignal) => Promise<void>;
  /**
   * Loads a page. `changes` merges into the current query; leaving out `page`
   * starts again from the first page.
   */
  fetchApplicants: (
    changes?: Partial<SponsorQuery>,
    page?: PageParams,
    signal?: AbortSignal,
  ) => Promise<void>;
}

let fetchSequence = 0;

export const useSponsorApplicantsStore = create<SponsorApplicantsState>(
  (set, get) => ({
    config: null,
    configLoading: false,
    applicants: [],
    loading: false,
    error: null,
    nextCursor: null,
    prevCursor: null,
    query: EMPTY_QUERY,

    fetchConfig: async (signal) => {
      set({ configLoading: true });
      const res = await fetchSponsorConfig(signal);
      if (signal?.aborted) return;
      set({
        config: res.status === 200 && res.data ? res.data : null,
        configLoading: false,
      });
    },

    fetchApplicants: async (changes, page, signal) => {
      const requestId = ++fetchSequence;
      const query = { ...get().query, ...changes };
      // Remember the filters at once so a page click mid-fetch keeps them.
      set({ query, loading: true, error: null });

      const res = await fetchSponsorApplicants(
        buildSponsorParams(query, page),
        signal,
      );

      if (requestId !== fetchSequence) return;
      if (signal?.aborted) {
        set({ loading: false });
        return;
      }

      if (res.status === 200 && res.data) {
        set({
          applicants: res.data.applicants,
          nextCursor: res.data.next_cursor ?? null,
          prevCursor: res.data.prev_cursor ?? null,
          loading: false,
        });
      } else {
        set({
          applicants: [],
          nextCursor: null,
          prevCursor: null,
          loading: false,
          error: res.error || "Unable to load applicants. Please try again.",
        });
      }
    },
  }),
);
