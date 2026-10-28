// In-person connect codes. A person's QR is a link to /u/<userId>?k=<key> and
// a sponsor booth's is /s/<sponsorId>, so a phone camera opens them too. The
// staff scanners read the same person code and send its key, the server's
// signature of the user ID: without it they refuse the scan, so a code made
// from an ID read off the directory never passes. Connecting needs only the ID.

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const PATH_PATTERN = new RegExp(`^/(u|s)/(${UUID})/?$`, "i");
const BARE_PATTERN = new RegExp(`^${UUID}$`, "i");

type ScannedCode = { kind: "user"; id: string } | { kind: "booth"; id: string };

/** A person's QR link; `key` is the scanKey from /auth/me. */
export function personCodeURL(
  userId: string,
  key?: string,
  origin = window.location.origin,
): string {
  const url = `${origin}/u/${userId}`;
  return key ? `${url}?k=${encodeURIComponent(key)}` : url;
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

export interface ScannedPersonCode {
  user_id: string;
  /** The code's signature; empty on bare IDs and unsigned links. */
  key: string;
}

/**
 * What a staff scanner sends for a scanned code. Anything that isn't a person
 * code is passed through as the ID, for the server to refuse.
 */
export function scannedPersonCode(text: string): ScannedPersonCode {
  const code = parseScanned(text);
  if (code?.kind !== "user") return { user_id: text.trim(), key: "" };
  let key = "";
  try {
    key = new URL(text.trim()).searchParams.get("k") ?? "";
  } catch {
    // a bare ID carries no key
  }
  return { user_id: code.id, key };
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
