// In-person connect codes. A person's QR is a link to /u/<userId> and a
// sponsor booth's is /s/<sponsorId>, so a phone camera opens them too. The
// check-in scanners read the same person code, and still accept the bare user
// ID that older codes and Wallet passes carry.

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const PATH_PATTERN = new RegExp(`^/(u|s)/(${UUID})/?$`, "i");
const BARE_PATTERN = new RegExp(`^${UUID}$`, "i");

export type ScannedCode =
  | { kind: "user"; id: string }
  | { kind: "booth"; id: string };

export function personCodeURL(
  userId: string,
  origin = window.location.origin,
): string {
  return `${origin}/u/${userId}`;
}

export function boothCodeURL(
  sponsorId: string,
  origin = window.location.origin,
): string {
  return `${origin}/s/${sponsorId}`;
}

/**
 * Reads a scanned QR. Any host is accepted, so a code printed on staging still
 * opens on prod: only the ID is used, never the link itself.
 */
export function parseScanned(text: string): ScannedCode | null {
  const value = text.trim();
  if (BARE_PATTERN.test(value)) return { kind: "user", id: value };

  let path: string;
  try {
    path = new URL(value).pathname;
  } catch {
    return null;
  }
  const match = PATH_PATTERN.exec(path);
  if (!match) return null;
  return { kind: match[1] === "u" ? "user" : "booth", id: match[2] };
}

/** The user ID a check-in scanner should send for a scanned person code. */
export function scannedUserId(text: string): string {
  const code = parseScanned(text);
  return code?.kind === "user" ? code.id : text.trim();
}

// A code opened while signed out is remembered across sign-in, including the
// magic link opening in another tab.
const RETURN_KEY = "harp:connect-return";
const RETURN_MAX_AGE_MS = 60 * 60 * 1000;

interface StoredReturn {
  path: string;
  saved_at: number;
}

/** Remembers a /u/ or /s/ path to open after sign-in; ignores anything else. */
export function rememberConnectPath(path: string, now = Date.now()): void {
  if (!PATH_PATTERN.test(path)) return;
  try {
    const stored: StoredReturn = { path, saved_at: now };
    localStorage.setItem(RETURN_KEY, JSON.stringify(stored));
  } catch {
    // ignore: storage blocked, they land on the dashboard instead
  }
}

/** The remembered path, if recent, and forgets it. */
export function takeConnectPath(now = Date.now()): string | null {
  try {
    const raw = localStorage.getItem(RETURN_KEY);
    if (!raw) return null;
    localStorage.removeItem(RETURN_KEY);
    const stored = JSON.parse(raw) as Partial<StoredReturn>;
    if (
      typeof stored.path !== "string" ||
      typeof stored.saved_at !== "number" ||
      !PATH_PATTERN.test(stored.path) ||
      now - stored.saved_at > RETURN_MAX_AGE_MS
    ) {
      return null;
    }
    return stored.path;
  } catch {
    return null;
  }
}
