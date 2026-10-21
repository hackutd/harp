import { useEffect, useState } from "react";

import { previewEmail } from "../api";
import type { EmailDraft, EmailPreview } from "../types";

export const PREVIEW_DEBOUNCE_MS = 400;

/**
 * Renders the draft on the server a moment after typing stops. Each new draft
 * aborts the request before it, so an older render never replaces a newer one.
 */
export function useEmailPreview(key: string | null, draft: EmailDraft | null) {
  const [preview, setPreview] = useState<EmailPreview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!key || !draft) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const res = await previewEmail(key, draft, controller.signal);
      if (controller.signal.aborted) return;
      if (res.status === 200 && res.data) {
        setPreview(res.data);
        setError(null);
      } else {
        setError(res.error ?? "Couldn't render the preview");
      }
    }, PREVIEW_DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, draft]);

  return { preview, error };
}
