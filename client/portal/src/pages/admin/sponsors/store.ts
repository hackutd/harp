import { toast } from "sonner";
import { create } from "zustand";

import { errorAlert } from "@/shared/lib/api";
import { prepareLogoForUpload } from "@/shared/lib/logo-image";

import {
  createSponsor as apiCreateSponsor,
  deleteSponsor as apiDeleteSponsor,
  fetchSponsorEditPermission,
  fetchSponsors,
  updateSponsor as apiUpdateSponsor,
  uploadSponsorLogo,
} from "./api";
import { MAX_LOGO_BYTES } from "./constants";
import type { Sponsor, SponsorPayload } from "./types";

export interface SponsorsState {
  sponsors: Sponsor[];
  canEdit: boolean;
  loading: boolean;
  saving: boolean;

  fetch: (signal?: AbortSignal) => Promise<void>;
  createSponsor: (payload: SponsorPayload) => Promise<string | null>;
  updateSponsor: (id: string, payload: SponsorPayload) => Promise<boolean>;
  deleteSponsor: (id: string) => Promise<boolean>;
  uploadLogo: (
    sponsorId: string,
    file: File,
  ) => Promise<{ success: boolean } | null>;
}

export const useSponsorsStore = create<SponsorsState>((set) => ({
  sponsors: [],
  canEdit: false,
  loading: false,
  saving: false,

  fetch: async (signal?: AbortSignal) => {
    set({ loading: true });

    const [listRes, permRes] = await Promise.all([
      fetchSponsors(signal),
      fetchSponsorEditPermission(signal),
    ]);

    if (signal?.aborted) return;

    const sponsors =
      listRes.status === 200 && listRes.data ? listRes.data.sponsors : [];
    const canEdit =
      permRes.status === 200 && permRes.data ? permRes.data.enabled : false;

    set({ sponsors, canEdit, loading: false });
  },

  createSponsor: async (payload: SponsorPayload) => {
    set({ saving: true });
    const res = await apiCreateSponsor(payload);
    if (res.status === 201 && res.data) {
      const created = res.data as Sponsor;
      set((state) => ({
        sponsors: [...state.sponsors, created],
        saving: false,
      }));
      return created.id;
    }
    errorAlert(res);
    set({ saving: false });
    return null;
  },

  updateSponsor: async (id: string, payload: SponsorPayload) => {
    set({ saving: true });
    const res = await apiUpdateSponsor(id, payload);
    if (res.status === 200 && res.data) {
      const updated = res.data;
      set((state) => ({
        sponsors: state.sponsors.map((s) =>
          s.id === id ? (updated as Sponsor) : s,
        ),
        saving: false,
      }));
      return true;
    }
    errorAlert(res);
    set({ saving: false });
    return false;
  },

  deleteSponsor: async (id: string) => {
    set({ saving: true });
    const res = await apiDeleteSponsor(id);
    if (res.status === 204) {
      set((state) => ({
        sponsors: state.sponsors.filter((s) => s.id !== id),
        saving: false,
      }));
      return true;
    }
    errorAlert(res);
    set({ saving: false });
    return false;
  },

  uploadLogo: async (sponsorId: string, file: File) => {
    let logo;
    try {
      logo = await prepareLogoForUpload(file);
    } catch {
      toast.error("Couldn't read that image. Try a different file.");
      return null;
    }
    if (logo.byteLength > MAX_LOGO_BYTES) {
      toast.error("Logo is still too large after compression.");
      return null;
    }

    const res = await uploadSponsorLogo(
      sponsorId,
      logo.base64,
      logo.contentType,
    );
    if (res.status === 200 && res.data) {
      set((state) => ({
        sponsors: state.sponsors.map((s) =>
          s.id === sponsorId ? (res.data as Sponsor) : s,
        ),
      }));
      return { success: true };
    }
    errorAlert(res);
    return null;
  },
}));
