import { toast } from "sonner";
import { create } from "zustand";

import { errorAlert } from "@/shared/lib/api";
import type { HardwareItem, HardwareRequest } from "@/shared/lib/hardware";
import { prepareLogoForUpload } from "@/shared/lib/logo-image";
import type { ApiResponse, ApplicationSchemaField } from "@/types";

import {
  approveHardwareRequest,
  checkoutHardwareRequest,
  createHardwareItem,
  deleteHardwareItem,
  deleteHardwarePhoto,
  fetchHardwareItems,
  fetchHardwareRequests,
  rejectHardwareRequest,
  returnHardwareRequest,
  setHardwareRequestsOpen,
  updateHardwareItem,
  uploadHardwarePhoto,
} from "./api";
import { MAX_PHOTO_BYTES } from "./constants";
import type {
  CheckoutPayload,
  HardwareActionResult,
  HardwareFilter,
  HardwareItemPayload,
  HardwareLine,
  HardwareRequestCounts,
  ReturnPayload,
} from "./types";

const EMPTY_COUNTS: HardwareRequestCounts = {
  pending: 0,
  held: 0,
  expired: 0,
  out: 0,
  closed: 0,
};

interface HardwareState {
  items: HardwareItem[];
  itemsLoading: boolean;
  requests: HardwareRequest[];
  counts: HardwareRequestCounts;
  schema: ApplicationSchemaField[];
  requestsOpen: boolean;
  requestsLoading: boolean;
  filter: HardwareFilter;
  query: string;
  selectedId: string | null;
  saving: boolean;

  fetchItems: (signal?: AbortSignal) => Promise<void>;
  /** Quiet refreshes (polling) leave the list on screen while they load. */
  fetchRequests: (signal?: AbortSignal, quiet?: boolean) => Promise<void>;
  setFilter: (filter: HardwareFilter) => void;
  setQuery: (query: string) => void;
  select: (id: string | null) => void;

  saveItem: (
    id: string | null,
    payload: HardwareItemPayload,
  ) => Promise<string | null>;
  deleteItem: (id: string) => Promise<boolean>;
  uploadPhoto: (id: string, file: File) => Promise<boolean>;
  removePhoto: (id: string) => Promise<boolean>;

  approve: (
    id: string,
    items: HardwareLine[],
    note: string,
  ) => Promise<HardwareActionResult>;
  reject: (id: string, note: string) => Promise<HardwareActionResult>;
  checkout: (
    id: string,
    payload: CheckoutPayload,
  ) => Promise<HardwareActionResult>;
  returnItems: (
    id: string,
    payload: ReturnPayload,
  ) => Promise<HardwareActionResult>;
  setRequestsOpen: (open: boolean) => Promise<void>;
}

export const useHardwareStore = create<HardwareState>((set, get) => {
  // A request action answers with the request as it now stands; the list and
  // stock both moved, so both are re-read.
  const refresh = () =>
    Promise.all([get().fetchRequests(undefined, true), get().fetchItems()]);

  const afterRequestAction = async (
    id: string,
    before: HardwareRequest | undefined,
    res: ApiResponse<{ request: HardwareRequest }>,
    success: string,
  ): Promise<HardwareActionResult> => {
    set({ saving: false });
    if (res.status !== 200 || !res.data) {
      errorAlert(res);
      if (res.status !== 409) return "failed";
      // A conflict is either stock another desk took (the dialog can be
      // fixed in place against fresh counts) or the request itself moving
      // on (the dialog is about a stale request and should close). Reload
      // both and tell them apart by whether the request changed.
      await refresh();
      const after = get().requests.find((r) => r.id === id);
      const unchanged =
        !!before && !!after && after.updated_at === before.updated_at;
      return unchanged ? "failed" : "moved";
    }
    toast.success(success);
    await refresh();
    return "done";
  };
  const current = (id: string) => get().requests.find((r) => r.id === id);

  return {
    items: [],
    itemsLoading: false,
    requests: [],
    counts: EMPTY_COUNTS,
    schema: [],
    requestsOpen: false,
    requestsLoading: false,
    filter: "pending",
    query: "",
    selectedId: null,
    saving: false,

    fetchItems: async (signal) => {
      if (get().items.length === 0) set({ itemsLoading: true });
      const res = await fetchHardwareItems(signal);
      if (signal?.aborted) return;
      if (res.status === 200 && res.data) {
        set({ items: res.data.items, itemsLoading: false });
      } else {
        set({ itemsLoading: false });
        errorAlert(res);
      }
    },

    fetchRequests: async (signal, quiet = false) => {
      const { filter, query } = get();
      if (!quiet) set({ requestsLoading: true });
      const res = await fetchHardwareRequests(filter, query, signal);
      if (signal?.aborted) return;
      // A tab switch or new search while this was in flight wins.
      if (get().filter !== filter || get().query !== query) return;
      if (res.status === 200 && res.data) {
        const { requests, counts, schema, requests_open } = res.data;
        const selectedId = get().selectedId;
        set({
          requests,
          counts,
          schema,
          requestsOpen: requests_open,
          requestsLoading: false,
          selectedId:
            selectedId && requests.some((r) => r.id === selectedId)
              ? selectedId
              : (requests[0]?.id ?? null),
        });
      } else {
        set({ requestsLoading: false });
        if (!quiet) errorAlert(res);
      }
    },

    setFilter: (filter) => {
      set({ filter, selectedId: null });
      void get().fetchRequests();
    },
    setQuery: (query) => {
      set({ query });
      void get().fetchRequests();
    },
    select: (selectedId) => set({ selectedId }),

    saveItem: async (id, payload) => {
      set({ saving: true });
      const res = id
        ? await updateHardwareItem(id, payload)
        : await createHardwareItem(payload);
      set({ saving: false });
      if ((res.status !== 200 && res.status !== 201) || !res.data) {
        errorAlert(res);
        return null;
      }
      const saved = res.data.item;
      set((s) => ({
        items: id
          ? s.items.map((i) => (i.id === id ? saved : i))
          : [...s.items, saved],
      }));
      return saved.id;
    },

    deleteItem: async (id) => {
      const res = await deleteHardwareItem(id);
      if (res.status !== 204 && res.status !== 200) {
        errorAlert(res);
        return false;
      }
      set((s) => ({ items: s.items.filter((i) => i.id !== id) }));
      return true;
    },

    uploadPhoto: async (id, file) => {
      let photo;
      try {
        photo = await prepareLogoForUpload(file);
      } catch {
        toast.error("Couldn't read that image. Try a different file.");
        return false;
      }
      if (photo.byteLength > MAX_PHOTO_BYTES) {
        toast.error("That photo is too large even after compressing it.");
        return false;
      }
      const res = await uploadHardwarePhoto(
        id,
        photo.base64,
        photo.contentType,
      );
      if (res.status !== 200 || !res.data) {
        errorAlert(res);
        return false;
      }
      const saved = res.data.item;
      set((s) => ({ items: s.items.map((i) => (i.id === id ? saved : i)) }));
      return true;
    },

    removePhoto: async (id) => {
      const res = await deleteHardwarePhoto(id);
      if (res.status !== 200 || !res.data) {
        errorAlert(res);
        return false;
      }
      const saved = res.data.item;
      set((s) => ({ items: s.items.map((i) => (i.id === id ? saved : i)) }));
      return true;
    },

    approve: async (id, items, note) => {
      const before = current(id);
      set({ saving: true });
      return afterRequestAction(
        id,
        before,
        await approveHardwareRequest(id, items, note),
        "Approved. The team has been notified.",
      );
    },
    reject: async (id, note) => {
      const before = current(id);
      set({ saving: true });
      return afterRequestAction(
        id,
        before,
        await rejectHardwareRequest(id, note),
        "Rejected. The team has been notified.",
      );
    },
    checkout: async (id, payload) => {
      const before = current(id);
      set({ saving: true });
      return afterRequestAction(
        id,
        before,
        await checkoutHardwareRequest(id, payload),
        "Checked out",
      );
    },
    returnItems: async (id, payload) => {
      const before = current(id);
      set({ saving: true });
      return afterRequestAction(
        id,
        before,
        await returnHardwareRequest(id, payload),
        payload.close ? "Request closed" : "Return recorded",
      );
    },

    setRequestsOpen: async (open) => {
      const res = await setHardwareRequestsOpen(open);
      if (res.status !== 200) {
        errorAlert(res);
        return;
      }
      set({ requestsOpen: open });
      toast.success(
        open ? "Hardware requests are open" : "Hardware requests are closed",
      );
    },
  };
});
