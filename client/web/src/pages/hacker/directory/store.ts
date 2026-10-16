import { create } from "zustand";

import { errorAlert } from "@/shared/lib/api";

import {
  fetchDirectory,
  fetchDirectoryMember,
  fetchDirectoryStatus,
} from "./api";
import type {
  DirectoryMember,
  DirectoryPage,
  DirectoryQuery,
  DirectoryStatus,
} from "./types";

interface DirectoryState {
  /** Null until loaded; drives the nav item, badge and welcome redirect. */
  status: DirectoryStatus | null;
  /** The page on screen; null until the first one loads. */
  page: DirectoryPage | null;
  /** A member opened by link who isn't on the page. */
  opened: DirectoryMember | null;
  loading: boolean;
  /** directoryQueryKey of the query `page` answers. */
  pageKey: string | null;
  lastQuery: DirectoryQuery | null;
  fetchStatus: (signal?: AbortSignal) => Promise<void>;
  /** Loads a page; with no query, reloads the last one. */
  fetchMembers: (query?: DirectoryQuery, signal?: AbortSignal) => Promise<void>;
  /** Loads one member into `opened`; false when they can't be seen. */
  fetchMember: (userId: string, signal?: AbortSignal) => Promise<boolean>;
  /** Swaps in a member the server just returned (after connecting, etc.). */
  replaceMember: (member: DirectoryMember) => void;
  /** Forgets a connection locally, hiding their contacts again. */
  dropConnection: (userId: string) => void;
  markWelcomed: () => void;
}

export const directoryQueryKey = (q: DirectoryQuery) => JSON.stringify(q);

type Patch = (m: DirectoryMember) => DirectoryMember;

/** Applies patch to userId wherever they appear: the page, your card, or `opened`. */
function patchMember(
  s: DirectoryState,
  userId: string,
  patch: Patch,
): Partial<DirectoryState> {
  const apply = (m: DirectoryMember) => (m.user_id === userId ? patch(m) : m);
  return {
    page: s.page && {
      ...s.page,
      members: s.page.members.map(apply),
      me: s.page.me && apply(s.page.me),
    },
    opened: s.opened && apply(s.opened),
  };
}

export const useDirectoryStore = create<DirectoryState>((set, get) => ({
  status: null,
  page: null,
  opened: null,
  // True from the start, so the page shows skeletons before its first fetch.
  loading: true,
  pageKey: null,
  lastQuery: null,

  fetchStatus: async (signal) => {
    const res = await fetchDirectoryStatus(signal);
    if (signal?.aborted) return;
    if (res.status === 200 && res.data) set({ status: res.data });
  },

  fetchMembers: async (query, signal) => {
    const q = query ?? get().lastQuery;
    if (!q) return;
    set({ loading: true, lastQuery: q });
    const res = await fetchDirectory(q, signal);
    if (signal?.aborted) return;
    // Otherwise a failed load reads as an empty directory.
    if (res.status !== 200) errorAlert(res);
    set({
      page: res.status === 200 && res.data ? res.data : null,
      pageKey: directoryQueryKey(q),
      loading: false,
    });
  },

  fetchMember: async (userId, signal) => {
    const res = await fetchDirectoryMember(userId, signal);
    if (signal?.aborted) return true;
    if (res.status !== 200 || !res.data) return false;
    set({ opened: res.data });
    return true;
  },

  replaceMember: (member) =>
    set((s) => patchMember(s, member.user_id, () => member)),

  dropConnection: (userId) =>
    set((s) => {
      const next = patchMember(s, userId, (m) => ({
        ...m,
        connection: null,
        discord: null,
        contacts: [],
      }));
      const tab = s.lastQuery?.tab;
      const dropped = next.page?.members.find((m) => m.user_id === userId);
      // Requests and connections only list people you're linked with, so they
      // leave at once. Their open card moves to `opened` to finish closing.
      if (
        next.page &&
        dropped &&
        (tab === "requests" || tab === "connections")
      ) {
        next.page = {
          ...next.page,
          members: next.page.members.filter((m) => m.user_id !== userId),
          total: Math.max(0, next.page.total - 1),
        };
        next.opened = dropped;
      }
      return next;
    }),

  markWelcomed: () =>
    set((s) => (s.status ? { status: { ...s.status, welcomed: true } } : {})),
}));
