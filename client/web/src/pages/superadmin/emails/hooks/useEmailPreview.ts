import { previewEmail } from "../api";
import type { EmailDraft } from "../types";
import { useDebouncedRequest } from "./useDebouncedRequest";

const fetchPreview = (
  [key, draft]: [string, EmailDraft],
  signal: AbortSignal,
) => previewEmail(key, draft, signal);

/** Renders the draft on the server a moment after typing stops. */
export function useEmailPreview(key: string | null, draft: EmailDraft | null) {
  const { data, error } = useDebouncedRequest(
    key && draft ? ([key, draft] as [string, EmailDraft]) : null,
    fetchPreview,
  );
  return { preview: data, error };
}
