import { create } from "zustand";

import { fetchDirectory, fetchDirectoryStatus } from "./api";
import type { DirectoryMember, DirectoryStatus } from "./types";

interface DirectoryState {
  /** Null until loaded; drives the nav item, badge and welcome redirect. */
  status: DirectoryStatus | null;
  members: DirectoryMember[];
  loading: boolean;
  fetchStatus: (signal?: AbortSignal) => Promise<void>;
  fetchMembers: (signal?: AbortSignal) => Promise<void>;
  /** Swaps in a member the server just returned (after connecting, etc.). */
  replaceMember: (member: DirectoryMember) => void;
  /** Forgets a connection locally, hiding their contacts again. */
  dropConnection: (userId: string) => void;
  markWelcomed: () => void;
}

export const useDirectoryStore = create<DirectoryState>((set) => ({
  status: null,
  members: [],
  loading: false,

  fetchStatus: async (signal) => {
    const res = await fetchDirectoryStatus(signal);
    if (signal?.aborted) return;
    if (res.status === 200 && res.data) set({ status: res.data });
  },

  fetchMembers: async (signal) => {
    set({ loading: true });
    const res = await fetchDirectory(signal);
    if (signal?.aborted) return;
    set({
      members: res.status === 200 && res.data ? res.data.members : [],
      loading: false,
    });
  },

  replaceMember: (member) =>
    set((s) => ({
      members: s.members.map((m) =>
        m.user_id === member.user_id ? member : m,
      ),
    })),

  dropConnection: (userId) =>
    set((s) => ({
      members: s.members.map((m) =>
        m.user_id === userId
          ? { ...m, connection: null, discord: null, contacts: [] }
          : m,
      ),
    })),

  markWelcomed: () =>
    set((s) => (s.status ? { status: { ...s.status, welcomed: true } } : {})),
}));
