import { toast } from "sonner";
import { create } from "zustand";

import { errorAlert } from "@/shared/lib/api";

import {
  fetchSponsorApplicants,
  fetchSponsorNotes,
  saveSponsorNote,
  setSponsorStar,
  setSponsorViewed,
} from "../applicants/api";
import type {
  SponsorApplicant,
  SponsorApplicantNote,
} from "../applicants/types";

interface SponsorGradingState {
  /** The applicants loaded so far; more pages are pulled in on demand. */
  applicants: SponsorApplicant[];
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  currentIndex: number;
  nextCursor: string | null;
  /** The list query the queue was opened with, without any page cursor. */
  params: URLSearchParams | null;
  notes: SponsorApplicantNote[];
  notesLoading: boolean;
  saving: boolean;
  /**
   * Loads the first page of the applicants `params` selects. A `cursor` (and
   * `direction`) opens the queue at that page of the list, and `start` is the
   * ID of the applicant to open on, when it is on that page.
   */
  fetchQueue: (params: URLSearchParams, signal?: AbortSignal) => Promise<void>;
  /** Appends the next page, when there is one. */
  loadMore: () => Promise<void>;
  navigateNext: () => Promise<void>;
  navigatePrev: () => void;
  loadNotes: () => Promise<void>;
  /** Saves the signed-in recruiter's note on the current applicant. */
  saveNote: (notes: string) => Promise<void>;
  /** Stars or unstars the current applicant at once, rolling back on failure. */
  toggleStar: () => Promise<void>;
  /** Marks the current applicant viewed or not at once, rolling back on failure. */
  toggleViewed: () => Promise<void>;
  reset: () => void;
}

const initialState = {
  applicants: [] as SponsorApplicant[],
  loading: false,
  loadingMore: false,
  error: null as string | null,
  currentIndex: 0,
  nextCursor: null as string | null,
  params: null as URLSearchParams | null,
  notes: [] as SponsorApplicantNote[],
  notesLoading: false,
  saving: false,
};

let fetchSequence = 0;
let notesSequence = 0;

/** The applicant being graded, or null when the queue is empty. */
export function currentApplicant(
  state: Pick<SponsorGradingState, "applicants" | "currentIndex">,
): SponsorApplicant | null {
  return state.applicants[state.currentIndex] ?? null;
}

/** True while another applicant can be stepped to, on this page or the next. */
export function canNavigateNext(
  state: Pick<
    SponsorGradingState,
    "applicants" | "currentIndex" | "nextCursor" | "loading" | "loadingMore"
  >,
): boolean {
  if (state.loading || state.loadingMore) return false;
  return (
    state.currentIndex < state.applicants.length - 1 ||
    state.nextCursor !== null
  );
}

export const useSponsorGradingStore = create<SponsorGradingState>(
  (set, get) => ({
    ...initialState,

    fetchQueue: async (params, signal) => {
      const requestId = ++fetchSequence;
      ++notesSequence;

      const request = new URLSearchParams(params);
      const start = request.get("start");
      request.delete("start");
      // Later pages continue from next_cursor, so the opening page's cursor
      // must not ride along with the query.
      const queue = new URLSearchParams(request);
      queue.delete("cursor");
      queue.delete("direction");
      set({ ...initialState, params: queue, loading: true });

      const res = await fetchSponsorApplicants(request, signal);

      if (requestId !== fetchSequence) return;
      if (signal?.aborted) {
        set({ loading: false });
        return;
      }
      if (res.status === 200 && res.data) {
        const applicants = res.data.applicants;
        set({
          applicants,
          nextCursor: res.data.next_cursor ?? null,
          currentIndex: Math.max(
            0,
            applicants.findIndex((a) => a.id === start),
          ),
          loading: false,
          error: null,
        });
        if (applicants.length > 0) await get().loadNotes();
      } else {
        set({
          loading: false,
          error: res.error || "Unable to load applicants. Please try again.",
        });
      }
    },

    loadMore: async () => {
      const { params, nextCursor, loading, loadingMore } = get();
      if (!params || !nextCursor || loading || loadingMore) return;
      const requestId = fetchSequence;
      set({ loadingMore: true });

      const pageParams = new URLSearchParams(params);
      pageParams.set("cursor", nextCursor);
      const res = await fetchSponsorApplicants(pageParams);

      // The queue was reset or reopened while this page was in flight.
      if (requestId !== fetchSequence) return;
      if (res.status === 200 && res.data) {
        const seen = new Set(get().applicants.map((a) => a.id));
        const fresh = res.data.applicants.filter((a) => !seen.has(a.id));
        set((state) => ({
          applicants: [...state.applicants, ...fresh],
          nextCursor: res.data?.next_cursor ?? null,
          loadingMore: false,
        }));
      } else {
        set({ loadingMore: false });
        errorAlert(res);
      }
    },

    navigateNext: async () => {
      if (!canNavigateNext(get())) return;
      const { applicants, currentIndex } = get();
      if (currentIndex >= applicants.length - 1) {
        await get().loadMore();
        // Nothing new arrived (failed, or the last page was shorter).
        if (get().currentIndex >= get().applicants.length - 1) return;
      }
      set((state) => ({ currentIndex: state.currentIndex + 1 }));
      void get().loadNotes();
    },

    navigatePrev: () => {
      const { currentIndex, loading } = get();
      if (loading || currentIndex === 0) return;
      set({ currentIndex: currentIndex - 1 });
      void get().loadNotes();
    },

    loadNotes: async () => {
      const applicant = currentApplicant(get());
      if (!applicant) return;
      const requestId = ++notesSequence;
      set({ notes: [], notesLoading: true });

      const res = await fetchSponsorNotes(applicant.id);

      // Guard against stale responses from rapid navigation
      if (requestId !== notesSequence) return;
      set({
        notes: res.status === 200 && res.data ? res.data.notes : [],
        notesLoading: false,
      });
    },

    saveNote: async (notes) => {
      const applicant = currentApplicant(get());
      if (!applicant || get().saving) return;
      const requestId = notesSequence;
      set({ saving: true });

      const res = await saveSponsorNote(applicant.id, notes);

      if (requestId !== notesSequence) return;
      if (res.status === 200 && res.data) {
        set({ notes: res.data.notes, saving: false });
        toast.success(notes.trim() ? "Note saved" : "Note removed");
      } else {
        set({ saving: false });
        errorAlert(res);
      }
    },

    toggleStar: async () => {
      const applicant = currentApplicant(get());
      if (!applicant) return;
      const starred = !applicant.starred;
      const mark = (value: boolean) =>
        set((state) => ({
          applicants: state.applicants.map((a) =>
            a.id === applicant.id ? { ...a, starred: value } : a,
          ),
        }));
      mark(starred);
      const res = await setSponsorStar(applicant.id, starred);
      if (res.status !== 200) {
        mark(!starred);
        errorAlert(res);
      }
    },

    toggleViewed: async () => {
      const applicant = currentApplicant(get());
      if (!applicant) return;
      const viewed = !applicant.viewed;
      const mark = (value: boolean) =>
        set((state) => ({
          applicants: state.applicants.map((a) =>
            a.id === applicant.id ? { ...a, viewed: value } : a,
          ),
        }));
      mark(viewed);
      const res = await setSponsorViewed(applicant.id, viewed);
      if (res.status !== 200) {
        mark(!viewed);
        errorAlert(res);
      }
    },

    reset: () => {
      ++fetchSequence;
      ++notesSequence;
      set(initialState);
    },
  }),
);
