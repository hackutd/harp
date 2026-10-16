import { create } from "zustand";

import { errorAlert } from "@/shared/lib/api";

import {
  fetchSponsorApplicants,
  fetchSponsorConfig,
  fetchSponsorStats,
  setSponsorStar,
  setSponsorViewed,
} from "./api";
import { buildSponsorParams, EMPTY_QUERY } from "./filters";
import type {
  PageParams,
  SponsorApplicant,
  SponsorApplicantStats,
  SponsorConfig,
  SponsorQuery,
} from "./types";

interface SponsorApplicantsState {
  config: SponsorConfig | null;
  configLoading: boolean;
  stats: SponsorApplicantStats | null;
  statsLoading: boolean;
  applicants: SponsorApplicant[];
  loading: boolean;
  error: string | null;
  nextCursor: string | null;
  prevCursor: string | null;
  /** Matches of the current query across every page, and those with resumes. */
  totalCount: number;
  resumeCount: number;
  query: SponsorQuery;
  /** The cursor the current page was fetched with; empty on the first page. */
  page: PageParams;
  fetchConfig: (signal?: AbortSignal) => Promise<void>;
  fetchStats: (signal?: AbortSignal) => Promise<void>;
  /**
   * Loads a page. `changes` merges into the current query; leaving out `page`
   * starts again from the first page.
   */
  fetchApplicants: (
    changes?: Partial<SponsorQuery>,
    page?: PageParams,
    signal?: AbortSignal,
  ) => Promise<void>;
  /** Stars or unstars at once, rolling back if the save fails. */
  toggleStar: (id: string, starred: boolean) => Promise<void>;
  /** Marks viewed or not at once, rolling back if the save fails. */
  toggleViewed: (id: string, viewed: boolean) => Promise<void>;
}

let fetchSequence = 0;

export const useSponsorApplicantsStore = create<SponsorApplicantsState>(
  (set, get) => ({
    config: null,
    configLoading: false,
    stats: null,
    statsLoading: false,
    applicants: [],
    // The first fetch waits on the config, so start loading, not empty.
    loading: true,
    error: null,
    nextCursor: null,
    prevCursor: null,
    totalCount: 0,
    resumeCount: 0,
    query: EMPTY_QUERY,
    page: {},

    fetchConfig: async (signal) => {
      set({ configLoading: true });
      const res = await fetchSponsorConfig(signal);
      if (signal?.aborted) return;
      set({
        config: res.status === 200 && res.data ? res.data : null,
        configLoading: false,
      });
    },

    fetchStats: async (signal) => {
      set({ statsLoading: true });
      const res = await fetchSponsorStats(signal);
      if (signal?.aborted) return;
      set({
        stats: res.status === 200 && res.data ? res.data : null,
        statsLoading: false,
      });
    },

    fetchApplicants: async (changes, page, signal) => {
      const requestId = ++fetchSequence;
      const query = { ...get().query, ...changes };
      // Remember the filters at once so a page click mid-fetch keeps them.
      set({ query, page: page ?? {}, loading: true, error: null });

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
          totalCount: res.data.total_count ?? 0,
          resumeCount: res.data.resume_count ?? 0,
          loading: false,
        });
      } else {
        set({
          applicants: [],
          nextCursor: null,
          prevCursor: null,
          totalCount: 0,
          resumeCount: 0,
          loading: false,
          error: res.error || "Unable to load applicants. Please try again.",
        });
      }
    },

    toggleStar: async (id, starred) => {
      // The overview's count moves with the row, so it never waits on a refetch.
      const mark = (value: boolean) =>
        set((state) => ({
          applicants: state.applicants.map((a) =>
            a.id === id ? { ...a, starred: value } : a,
          ),
          stats: bumpStat(state.stats, "starred", value),
        }));
      mark(starred);
      const res = await setSponsorStar(id, starred);
      if (res.status !== 200) {
        mark(!starred);
        errorAlert(res);
      }
    },

    toggleViewed: async (id, viewed) => {
      const mark = (value: boolean) =>
        set((state) => ({
          applicants: state.applicants.map((a) =>
            a.id === id ? { ...a, viewed: value } : a,
          ),
          stats: bumpStat(state.stats, "viewed", value),
        }));
      mark(viewed);
      const res = await setSponsorViewed(id, viewed);
      if (res.status !== 200) {
        mark(!viewed);
        errorAlert(res);
      }
    },
  }),
);

/** Nudges one team count up or down, clamped so a double toggle cannot go negative. */
function bumpStat(
  stats: SponsorApplicantStats | null,
  key: "starred" | "viewed",
  on: boolean,
): SponsorApplicantStats | null {
  if (!stats) return null;
  const next = stats[key] + (on ? 1 : -1);
  return { ...stats, [key]: Math.min(stats.total, Math.max(0, next)) };
}
