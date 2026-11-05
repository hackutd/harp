import { useEffect, useState } from "react";

import { getBuffer } from "@/shared/lib/api";

interface FileBytes {
  data: ArrayBuffer | null;
  error: string;
}

/**
 * Loads a file's bytes from the API, or nothing while endpoint is null. A new
 * endpoint (a new file version) loads afresh; until it arrives the hook
 * returns null rather than the previous file.
 */
export function useFileBytes(endpoint: string | null): FileBytes | null {
  const [state, setState] = useState<(FileBytes & { endpoint: string }) | null>(
    null,
  );

  useEffect(() => {
    if (!endpoint) return;
    const controller = new AbortController();
    void getBuffer(endpoint, controller.signal).then((res) => {
      if (controller.signal.aborted) return;
      setState({
        endpoint,
        data: res.status === 200 && res.data ? res.data : null,
        error: res.status === 200 ? "" : (res.error ?? "Couldn't load it."),
      });
    });
    return () => controller.abort();
  }, [endpoint]);

  return endpoint && state?.endpoint === endpoint ? state : null;
}
