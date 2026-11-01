import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router";

import { errorAlert } from "@/shared/lib/api";
import type { ApiResponse, ApplicationSchemaField } from "@/types";

import { fetchHardwarePage } from "./api";
import { fetchPrintsPage } from "./prints/api";
import type { PrintsPageData } from "./prints/types";
import type { HardwarePageData } from "./types";

// Approvals, lapsing holds, checkouts and the print queue all move at the
// desks, not here, so the page catches up while it sits open.
const PAGE_POLL_MS = 30_000;

// A refresh mustn't hand an open form a new schema object, which would wipe
// half-typed answers.
function keepSchema<T extends { schema: ApplicationSchemaField[] }>(
  prev: T | null,
  next: T,
): T {
  return prev && JSON.stringify(prev.schema) === JSON.stringify(next.schema)
    ? { ...next, schema: prev.schema }
    : next;
}

/**
 * Both halves of the Hardware & 3D prints page, loaded together and kept
 * fresh, so the In progress list covers both whichever tab is open.
 * onHardware sees each fresh hardware page (to trim the cart to stock); pass
 * a stable callback.
 */
export function useHardwareDesk(onHardware?: (page: HardwarePageData) => void) {
  const navigate = useNavigate();
  const [hardware, setHardware] = useState<HardwarePageData | null>(null);
  const [prints, setPrints] = useState<PrintsPageData | null>(null);
  const [loading, setLoading] = useState(true);

  const loadOne = useCallback(
    async <T extends { schema: ApplicationSchemaField[] }>(
      fetcher: (signal?: AbortSignal) => Promise<ApiResponse<T>>,
      set: React.Dispatch<React.SetStateAction<T | null>>,
      signal?: AbortSignal,
    ) => {
      const res = await fetcher(signal);
      if (signal?.aborted) return null;
      if (res.status === 200 && res.data) {
        const page = res.data;
        set((prev) => keepSchema(prev, page));
        return page;
      }
      if (res.status === 403) {
        // Not RSVPed: the page isn't theirs yet.
        navigate("/app", { replace: true });
      } else {
        errorAlert(res);
      }
      return null;
    },
    [navigate],
  );

  const reloadHardware = useCallback(
    async (signal?: AbortSignal) => {
      const page = await loadOne(fetchHardwarePage, setHardware, signal);
      if (page) onHardware?.(page);
    },
    [loadOne, onHardware],
  );
  const reloadPrints = useCallback(
    (signal?: AbortSignal) => loadOne(fetchPrintsPage, setPrints, signal),
    [loadOne],
  );
  const reload = useCallback(
    (signal?: AbortSignal) =>
      Promise.all([reloadHardware(signal), reloadPrints(signal)]),
    [reloadHardware, reloadPrints],
  );

  useEffect(() => {
    const controller = new AbortController();
    void reload(controller.signal).then(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [reload]);

  // Catch up when the tab comes back, and keep up while it stays open.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") void reload();
    };
    document.addEventListener("visibilitychange", refresh);
    const timer = setInterval(refresh, PAGE_POLL_MS);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      clearInterval(timer);
    };
  }, [reload]);

  return {
    hardware,
    prints,
    loading,
    setHardware,
    setPrints,
    reloadHardware,
    reloadPrints,
  };
}
