/** One zip's worth of resumes: `first` to `last`, counted from 1. */
export interface ResumePart {
  number: number;
  first: number;
  last: number;
}

/** Splits `total` resumes into parts of at most `size`, in download order. */
export function resumeParts(total: number, size: number): ResumePart[] {
  if (total <= 0 || size <= 0) return [];
  const parts: ResumePart[] = [];
  for (let first = 1; first <= total; first += size) {
    parts.push({
      number: parts.length + 1,
      first,
      last: Math.min(first + size - 1, total),
    });
  }
  return parts;
}

const STORAGE_PREFIX = "sponsor-resume-parts:";

/**
 * Which parts of a download were already fetched, remembered per query for
 * the browser session so a reload mid-way does not lose the tally. The parts
 * only line up while the query (and so the pool) is the same.
 */
export function loadDownloadedParts(queryKey: string): Set<number> {
  try {
    const raw = sessionStorage.getItem(STORAGE_PREFIX + queryKey);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return new Set(
      Array.isArray(parsed)
        ? parsed.filter((n): n is number => Number.isInteger(n))
        : [],
    );
  } catch {
    return new Set();
  }
}

export function saveDownloadedParts(queryKey: string, parts: Set<number>) {
  try {
    if (parts.size === 0) {
      sessionStorage.removeItem(STORAGE_PREFIX + queryKey);
    } else {
      sessionStorage.setItem(
        STORAGE_PREFIX + queryKey,
        JSON.stringify([...parts].sort((a, b) => a - b)),
      );
    }
  } catch {
    // Private mode or a full store: the tally just does not survive a reload.
  }
}
