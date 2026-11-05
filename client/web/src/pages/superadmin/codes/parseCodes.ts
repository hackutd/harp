/**
 * Codes from a pasted list or an uploaded CSV: one per line, the first column
 * of each, trimmed and unquoted, without a "code" header, blanks or repeats.
 * Windows line endings are fine.
 */
export function parseCodes(text: string): string[] {
  const codes = text
    .split(/\r?\n/)
    .map((line) =>
      line
        .split(",")[0]
        .trim()
        .replace(/^"(.*)"$/, "$1")
        .trim(),
    )
    .filter(Boolean);
  if (codes[0]?.toLowerCase() === "code") codes.shift();
  return [...new Set(codes)];
}
