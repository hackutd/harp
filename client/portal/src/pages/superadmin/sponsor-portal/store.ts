import { create } from "zustand";

import { errorAlert } from "@/shared/lib/api";
import type { ApplicationSchemaField } from "@/types";

import {
  createSponsorAccess,
  deleteSponsorAccess,
  fetchApplicationFields,
  fetchSponsorAccess,
  fetchSponsorOptions,
  fetchSponsorPortalSettings,
  saveSponsorPortalSettings,
  updateSponsorAccess,
} from "./api";
import type {
  SponsorAccess,
  SponsorAccessPayload,
  SponsorOption,
  SponsorPortalSettings,
} from "./types";

export interface SponsorPortalState {
  access: SponsorAccess[];
  settings: SponsorPortalSettings | null;
  fields: ApplicationSchemaField[];
  sponsors: SponsorOption[];
  loading: boolean;
  saving: boolean;

  fetch: (signal?: AbortSignal) => Promise<void>;
  saveSettings: (settings: SponsorPortalSettings) => Promise<boolean>;
  createAccess: (payload: SponsorAccessPayload) => Promise<boolean>;
  updateAccess: (id: string, payload: SponsorAccessPayload) => Promise<boolean>;
  deleteAccess: (id: string) => Promise<boolean>;
}

export const useSponsorPortalStore = create<SponsorPortalState>((set) => ({
  access: [],
  settings: null,
  fields: [],
  sponsors: [],
  loading: false,
  saving: false,

  fetch: async (signal) => {
    set({ loading: true });
    const [access, settings, fields, sponsors] = await Promise.all([
      fetchSponsorAccess(signal),
      fetchSponsorPortalSettings(signal),
      fetchApplicationFields(signal),
      fetchSponsorOptions(signal),
    ]);
    if (signal?.aborted) return;

    for (const res of [access, settings, fields, sponsors]) {
      if (res.status !== 200) errorAlert(res);
    }
    set({
      access: access.data?.access ?? [],
      settings: settings.data ?? null,
      fields: fields.data?.fields ?? [],
      sponsors: sponsors.data?.sponsors ?? [],
      loading: false,
    });
  },

  saveSettings: async (settings) => {
    set({ saving: true });
    const res = await saveSponsorPortalSettings(settings);
    if (res.status === 200 && res.data) {
      set({ settings: res.data, saving: false });
      return true;
    }
    errorAlert(res);
    set({ saving: false });
    return false;
  },

  createAccess: async (payload) => {
    set({ saving: true });
    const res = await createSponsorAccess(payload);
    if (res.status === 201 && res.data) {
      const created = res.data;
      set((state) => ({ access: [...state.access, created], saving: false }));
      return true;
    }
    errorAlert(res);
    set({ saving: false });
    return false;
  },

  updateAccess: async (id, payload) => {
    set({ saving: true });
    const res = await updateSponsorAccess(id, payload);
    if (res.status === 200 && res.data) {
      const updated = res.data;
      set((state) => ({
        access: state.access.map((a) => (a.id === id ? updated : a)),
        saving: false,
      }));
      return true;
    }
    errorAlert(res);
    set({ saving: false });
    return false;
  },

  deleteAccess: async (id) => {
    set({ saving: true });
    const res = await deleteSponsorAccess(id);
    if (res.status === 204) {
      set((state) => ({
        access: state.access.filter((a) => a.id !== id),
        saving: false,
      }));
      return true;
    }
    errorAlert(res);
    set({ saving: false });
    return false;
  },
}));
