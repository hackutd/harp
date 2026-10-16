import { useEffect, useMemo, useState } from "react";

import { fetchEventTimeline } from "../api";
import { browserTimeZone } from "../timeline";
import type { EventTimeline } from "../types";

interface UseEventTimelineResult {
  data: EventTimeline | null;
  loading: boolean;
  error: string | null;
}

/**
 * Loads the hourly scan series the first time `enabled` turns on (the
 * applicants page's event mode), then keeps it for the rest of the mount.
 */
export function useEventTimeline(enabled: boolean): UseEventTimelineResult {
  const [timeZone] = useState(browserTimeZone);
  const [data, setData] = useState<EventTimeline | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const loaded = data !== null || error !== null;

  useEffect(() => {
    if (!enabled || loaded) return;
    const controller = new AbortController();

    (async () => {
      setLoading(true);
      const res = await fetchEventTimeline(timeZone, controller.signal);
      if (controller.signal.aborted) return;

      if (res.status === 200 && res.data) {
        setData(res.data);
      } else {
        setError(res.error || "Unable to load the event timeline.");
      }
      setLoading(false);
    })();

    return () => controller.abort();
  }, [enabled, loaded, timeZone]);

  // Stable while unchanged, so the memoized overview skips re-renders.
  return useMemo(() => ({ data, loading, error }), [data, loading, error]);
}
