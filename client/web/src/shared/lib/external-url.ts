// Stored links are rendered as hrefs and iframe srcs, so anything other than
// an absolute http(s) URL (javascript:, data:, relative paths) is dropped.
export function safeExternalURL(raw: string | null | undefined): string | null {
  const value = raw?.trim();
  if (!value) return null;
  try {
    const { protocol } = new URL(value);
    return protocol === "http:" || protocol === "https:" ? value : null;
  } catch {
    return null;
  }
}
