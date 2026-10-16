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
  makeUserSponsor,
  saveSponsorPortalSettings,
  updateSponsorAccess,
} from "./api";
import type {
  ExistingUser,
  SavedSponsorAccess,
  SponsorAccess,
  SponsorAccessPayload,
  SponsorOption,
  SponsorPortalSettings,
} from "./types";

/**
 * Accounts that already existed for the email or domain just saved. Shown
 * after a save so the super admin knows the grant did not change their role.
 */
export interface ExistingAccounts {
  access: SponsorAccess;
  users: ExistingUser[];
  /** All matches; users is capped by the server. */
  count: number;
}

export interface SponsorPortalState {
  access: SponsorAccess[];
  settings: SponsorPortalSettings | null;
  fields: ApplicationSchemaField[];
  sponsors: SponsorOption[];
  loading: boolean;
  saving: boolean;
  existingAccounts: ExistingAccounts | null;
  switchingUserId: string | null;

  fetch: (signal?: AbortSignal) => Promise<void>;
  saveSettings: (settings: SponsorPortalSettings) => Promise<boolean>;
  createAccess: (payload: SponsorAccessPayload) => Promise<boolean>;
  updateAccess: (id: string, payload: SponsorAccessPayload) => Promise<boolean>;
  deleteAccess: (id: string) => Promise<boolean>;
  dismissExistingAccounts: () => void;
  /** Switches one of the existing accounts to the sponsor role now. */
  makeSponsor: (userId: string) => Promise<boolean>;
}

// Splits a save response into the list entry and the accounts it matched;
// null when nobody has signed up with that email or domain yet.
function splitSaved(saved: SavedSponsorAccess): {
  entry: SponsorAccess;
  existing: ExistingAccounts | null;
} {
  const { existing_users, existing_user_count, ...entry } = saved;
  const existing =
    existing_user_count > 0
      ? { access: entry, users: existing_users, count: existing_user_count }
      : null;
  return { entry, existing };
}

export const useSponsorPortalStore = create<SponsorPortalState>((set) => ({
  access: [],
  settings: null,
  fields: [],
  sponsors: [],
  loading: false,
  saving: false,
  existingAccounts: null,
  switchingUserId: null,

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
      const { entry, existing } = splitSaved(res.data);
      set((state) => ({
        access: [...state.access, entry],
        existingAccounts: existing,
        saving: false,
      }));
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
      const { entry, existing } = splitSaved(res.data);
      set((state) => ({
        access: state.access.map((a) => (a.id === id ? entry : a)),
        existingAccounts: existing,
        saving: false,
      }));
      return true;
    }
    errorAlert(res);
    set({ saving: false });
    return false;
  },

  dismissExistingAccounts: () => set({ existingAccounts: null }),

  makeSponsor: async (userId) => {
    set({ switchingUserId: userId });
    const res = await makeUserSponsor(userId);
    if (res.status === 200) {
      set((state) => ({
        existingAccounts: state.existingAccounts && {
          ...state.existingAccounts,
          users: state.existingAccounts.users.map((u) =>
            u.id === userId ? { ...u, role: "sponsor" } : u,
          ),
        },
        switchingUserId: null,
      }));
      return true;
    }
    errorAlert(res);
    set({ switchingUserId: null });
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
