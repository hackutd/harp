import { create } from "zustand";

import { errorAlert } from "@/shared/lib/api";

import {
  createChatFact as apiCreateChatFact,
  createChatStarter as apiCreateChatStarter,
  deleteChatBlock,
  deleteChatFact as apiDeleteChatFact,
  deleteChatStarter as apiDeleteChatStarter,
  fetchChatBlocks,
  fetchChatFacts,
  fetchChatHackerpack,
  fetchChatSettings,
  fetchChatStarters,
  refreshChatHackerpack,
  updateChatFact as apiUpdateChatFact,
  updateChatHackerpackUrl,
  updateChatSettings,
  updateChatStarter as apiUpdateChatStarter,
} from "./api";
import type {
  ChatBlock,
  ChatFact,
  ChatFactPayload,
  ChatHackerpack,
  ChatSettingsUpdate,
  ChatStarter,
  ChatStarterPayload,
} from "./types";

// Equal orders keep the order they were added in, as the server lists them.
function sortByOrder<T extends { display_order: number; created_at: string }>(
  facts: T[],
): T[] {
  return [...facts].sort(
    (a, b) =>
      a.display_order - b.display_order ||
      a.created_at.localeCompare(b.created_at),
  );
}

interface ChatbotState {
  facts: ChatFact[];
  starters: ChatStarter[];
  blocks: ChatBlock[];
  /** Null until the server has answered. */
  hackerpack: ChatHackerpack | null;
  refreshing: boolean;
  /** Null until the server has answered. */
  requestsPerHour: number | null;
  /** The on/off switch; null until the server has answered. */
  enabled: boolean | null;
  configured: boolean;
  loading: boolean;
  saving: boolean;
  savingLimit: boolean;

  fetch: (signal?: AbortSignal) => Promise<void>;
  saveSettings: (update: ChatSettingsUpdate) => Promise<boolean>;
  saveHackerpackUrl: (url: string) => Promise<boolean>;
  createFact: (payload: ChatFactPayload) => Promise<string | null>;
  updateFact: (id: string, payload: ChatFactPayload) => Promise<boolean>;
  deleteFact: (id: string) => Promise<boolean>;
  createStarter: (payload: ChatStarterPayload) => Promise<boolean>;
  updateStarter: (id: string, payload: ChatStarterPayload) => Promise<boolean>;
  deleteStarter: (id: string) => Promise<boolean>;
  unblock: (userId: string) => Promise<boolean>;
  refreshHackerpack: () => Promise<ChatHackerpack | null>;
}

export const useChatbotStore = create<ChatbotState>((set) => ({
  facts: [],
  starters: [],
  blocks: [],
  hackerpack: null,
  refreshing: false,
  requestsPerHour: null,
  enabled: null,
  configured: false,
  loading: false,
  saving: false,
  savingLimit: false,

  fetch: async (signal?: AbortSignal) => {
    set({ loading: true });

    const [settingsRes, factsRes, startersRes, blocksRes, hackerpackRes] =
      await Promise.all([
        fetchChatSettings(signal),
        fetchChatFacts(signal),
        fetchChatStarters(signal),
        fetchChatBlocks(signal),
        fetchChatHackerpack(signal),
      ]);

    if (signal?.aborted) return;

    set({
      facts:
        factsRes.status === 200 && factsRes.data
          ? sortByOrder(factsRes.data.facts)
          : [],
      starters:
        startersRes.status === 200 && startersRes.data
          ? sortByOrder(startersRes.data.starters)
          : [],
      blocks:
        blocksRes.status === 200 && blocksRes.data ? blocksRes.data.blocks : [],
      hackerpack:
        hackerpackRes.status === 200 && hackerpackRes.data
          ? hackerpackRes.data
          : null,
      ...(settingsRes.status === 200 && settingsRes.data
        ? {
            enabled: settingsRes.data.enabled,
            requestsPerHour: settingsRes.data.requests_per_hour,
            configured: settingsRes.data.configured,
          }
        : {}),
      loading: false,
    });
  },

  saveSettings: async (update: ChatSettingsUpdate) => {
    set({ savingLimit: true });
    const res = await updateChatSettings(update);
    if (res.status === 200 && res.data) {
      set({
        enabled: res.data.enabled,
        requestsPerHour: res.data.requests_per_hour,
        configured: res.data.configured,
        savingLimit: false,
      });
      return true;
    }
    errorAlert(res);
    set({ savingLimit: false });
    return false;
  },

  createFact: async (payload: ChatFactPayload) => {
    set({ saving: true });
    const res = await apiCreateChatFact(payload);
    if (res.status === 201 && res.data) {
      const created = res.data;
      set((state) => ({
        facts: sortByOrder([...state.facts, created]),
        saving: false,
      }));
      return created.id;
    }
    errorAlert(res);
    set({ saving: false });
    return null;
  },

  updateFact: async (id: string, payload: ChatFactPayload) => {
    set({ saving: true });
    const res = await apiUpdateChatFact(id, payload);
    if (res.status === 200 && res.data) {
      const updated = res.data;
      set((state) => ({
        facts: sortByOrder(state.facts.map((f) => (f.id === id ? updated : f))),
        saving: false,
      }));
      return true;
    }
    errorAlert(res);
    set({ saving: false });
    return false;
  },

  deleteFact: async (id: string) => {
    set({ saving: true });
    const res = await apiDeleteChatFact(id);
    if (res.status === 204) {
      set((state) => ({
        facts: state.facts.filter((f) => f.id !== id),
        saving: false,
      }));
      return true;
    }
    errorAlert(res);
    set({ saving: false });
    return false;
  },

  createStarter: async (payload: ChatStarterPayload) => {
    set({ saving: true });
    const res = await apiCreateChatStarter(payload);
    if (res.status === 201 && res.data) {
      const created = res.data;
      set((state) => ({
        starters: sortByOrder([...state.starters, created]),
        saving: false,
      }));
      return true;
    }
    errorAlert(res);
    set({ saving: false });
    return false;
  },

  updateStarter: async (id: string, payload: ChatStarterPayload) => {
    set({ saving: true });
    const res = await apiUpdateChatStarter(id, payload);
    if (res.status === 200 && res.data) {
      const updated = res.data;
      set((state) => ({
        starters: sortByOrder(
          state.starters.map((s) => (s.id === id ? updated : s)),
        ),
        saving: false,
      }));
      return true;
    }
    errorAlert(res);
    set({ saving: false });
    return false;
  },

  deleteStarter: async (id: string) => {
    set({ saving: true });
    const res = await apiDeleteChatStarter(id);
    if (res.status === 204) {
      set((state) => ({
        starters: state.starters.filter((s) => s.id !== id),
        saving: false,
      }));
      return true;
    }
    errorAlert(res);
    set({ saving: false });
    return false;
  },

  unblock: async (userId: string) => {
    set({ saving: true });
    const res = await deleteChatBlock(userId);
    // 404: the block already lapsed, which is what was wanted.
    if (res.status === 204 || res.status === 404) {
      set((state) => ({
        blocks: state.blocks.filter((b) => b.user_id !== userId),
        saving: false,
      }));
      return true;
    }
    errorAlert(res);
    set({ saving: false });
    return false;
  },

  saveHackerpackUrl: async (url: string) => {
    set({ saving: true });
    const res = await updateChatHackerpackUrl(url);
    if (res.status === 200 && res.data) {
      set({ hackerpack: res.data, saving: false });
      return true;
    }
    errorAlert(res);
    set({ saving: false });
    return false;
  },

  refreshHackerpack: async () => {
    set({ refreshing: true });
    const res = await refreshChatHackerpack();
    if (res.status === 200 && res.data) {
      set({ hackerpack: res.data, refreshing: false });
      return res.data;
    }
    errorAlert(res);
    set({ refreshing: false });
    return null;
  },
}));
