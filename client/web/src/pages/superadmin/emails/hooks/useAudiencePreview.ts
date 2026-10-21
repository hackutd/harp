import { previewAudience } from "../api";
import type { EmailAudience } from "../types";
import { useDebouncedRequest } from "./useDebouncedRequest";

const fetchAudience = (
  [key, audience]: [string, EmailAudience],
  signal: AbortSignal,
) => previewAudience(key, audience, signal);

/**
 * Counts who an audience reaches a moment after the filters stop changing.
 * Null audience (e.g. an empty pasted list) counts nothing.
 */
export function useAudiencePreview(
  templateKey: string,
  audience: EmailAudience | null,
) {
  const { data, error } = useDebouncedRequest(
    audience ? ([templateKey, audience] as [string, EmailAudience]) : null,
    fetchAudience,
  );
  return { summary: data, error };
}
