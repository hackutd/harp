import { useEffect, useState } from "react";

import type { ApiResponse } from "@/types";

export const DEBOUNCE_MS = 400;

/**
 * Calls fetcher with inputs a moment after inputs stop changing. Inputs are
 * compared by their JSON, and each change aborts the request before it, so an
 * older response never replaces a newer one. Null inputs fetch nothing.
 * fetcher must be stable (defined outside the component).
 *
 * Mount the caller under a React key per subject so a new subject starts blank.
 */
export function useDebouncedRequest<I, T>(
  inputs: I | null,
  fetcher: (inputs: I, signal: AbortSignal) => Promise<ApiResponse<T>>,
) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const key = inputs === null ? null : JSON.stringify(inputs);

  useEffect(() => {
    if (key === null) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const res = await fetcher(JSON.parse(key) as I, controller.signal);
      if (controller.signal.aborted) return;
      if (res.status === 200 && res.data) {
        setData(res.data);
        setError(null);
      } else {
        setError(res.error ?? "Request failed");
      }
    }, DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, fetcher]);

  return { data, error };
}
