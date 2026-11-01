import { toast } from "sonner";
import { create } from "zustand";

import { errorAlert } from "@/shared/lib/api";
import type { PrintBed, Printer, PrintJob } from "@/shared/lib/prints";
import type { ApplicationSchemaField } from "@/types";

import {
  actOnPrint,
  createPrinter,
  deletePrinter,
  fetchPrintJobs,
  savePrintBedSize,
  setPrintRequestsOpen,
  updatePrinter,
} from "./api";
import type {
  PrintAction,
  PrintActionInput,
  PrintActionResult,
  PrinterPayload,
  PrintFilter,
  PrintJobCounts,
} from "./types";

const EMPTY_COUNTS: PrintJobCounts = {
  review: 0,
  changes: 0,
  queue: 0,
  printing: 0,
  ready: 0,
  done: 0,
};

const DONE_MESSAGES: Record<PrintAction, string> = {
  approve: "Approved and queued",
  changes: "Sent back to the team",
  reject: "Print turned down",
  start: "Print started",
  retry: "Back in the queue",
  done: "Ready for pickup; the team has been told",
  pickup: "Picked up",
};

interface PrintsState {
  jobs: PrintJob[];
  counts: PrintJobCounts;
  printing: PrintJob[];
  printers: Printer[];
  schema: ApplicationSchemaField[];
  requestsOpen: boolean;
  bed: PrintBed;
  loading: boolean;
  filter: PrintFilter;
  query: string;
  selectedId: string | null;
  saving: boolean;

  /** Quiet refreshes (polling) leave the list on screen while they load. */
  fetchJobs: (signal?: AbortSignal, quiet?: boolean) => Promise<void>;
  setFilter: (filter: PrintFilter) => void;
  setQuery: (query: string) => void;
  select: (id: string | null) => void;
  act: (
    id: string,
    action: PrintAction,
    input?: PrintActionInput,
  ) => Promise<PrintActionResult>;
  savePrinter: (id: string | null, payload: PrinterPayload) => Promise<boolean>;
  removePrinter: (id: string) => Promise<boolean>;
  setRequestsOpen: (open: boolean) => Promise<void>;
  saveBed: (bed: PrintBed) => Promise<boolean>;
}

export const usePrintsStore = create<PrintsState>((set, get) => ({
  jobs: [],
  counts: EMPTY_COUNTS,
  printing: [],
  printers: [],
  schema: [],
  requestsOpen: false,
  bed: { x: 256, y: 256, z: 256 },
  loading: false,
  filter: "review",
  query: "",
  selectedId: null,
  saving: false,

  fetchJobs: async (signal, quiet) => {
    if (!quiet) set({ loading: true });
    const { filter, query } = get();
    const res = await fetchPrintJobs(filter, query, signal);
    if (signal?.aborted) return;
    // The tab or search changed while this was loading: a newer fetch owns
    // the list.
    if (filter !== get().filter || query !== get().query) return;
    if (res.status === 200 && res.data) {
      set({
        jobs: res.data.jobs,
        counts: res.data.counts,
        printing: res.data.printing,
        printers: res.data.printers,
        schema: res.data.schema,
        requestsOpen: res.data.requests_open,
        bed: res.data.bed,
        loading: false,
      });
    } else {
      set({ loading: false });
      if (!quiet) errorAlert(res);
    }
  },

  setFilter: (filter) => {
    set({ filter, selectedId: null });
    void get().fetchJobs();
  },

  setQuery: (query) => {
    set({ query });
    void get().fetchJobs();
  },

  select: (selectedId) => set({ selectedId }),

  act: async (id, action, input = {}) => {
    set({ saving: true });
    const res = await actOnPrint(id, action, input);
    set({ saving: false });
    if (res.status === 200 && res.data) {
      toast.success(DONE_MESSAGES[action]);
      await get().fetchJobs(undefined, true);
      return "done";
    }
    errorAlert(res);
    // A conflict means the job or printer moved on under the desk: show
    // where things stand now.
    if (res.status === 409) {
      await get().fetchJobs(undefined, true);
      return "moved";
    }
    return "failed";
  },

  savePrinter: async (id, payload) => {
    set({ saving: true });
    const res = id
      ? await updatePrinter(id, payload)
      : await createPrinter(payload);
    set({ saving: false });
    if ((res.status === 200 || res.status === 201) && res.data) {
      toast.success(id ? "Printer saved" : "Printer added");
      await get().fetchJobs(undefined, true);
      return true;
    }
    errorAlert(res);
    return false;
  },

  removePrinter: async (id) => {
    const res = await deletePrinter(id);
    if (res.status === 204) {
      toast.success("Printer removed");
      await get().fetchJobs(undefined, true);
      return true;
    }
    errorAlert(res);
    return false;
  },

  setRequestsOpen: async (open) => {
    const previous = get().requestsOpen;
    set({ requestsOpen: open });
    const res = await setPrintRequestsOpen(open);
    if (res.status === 200) {
      toast.success(open ? "3D prints are open" : "3D prints are closed");
    } else {
      set({ requestsOpen: previous });
      errorAlert(res);
    }
  },

  saveBed: async (bed) => {
    const res = await savePrintBedSize(bed);
    if (res.status === 200 && res.data) {
      set({ bed: res.data });
      toast.success("Bed size saved");
      return true;
    }
    errorAlert(res);
    return false;
  },
}));
