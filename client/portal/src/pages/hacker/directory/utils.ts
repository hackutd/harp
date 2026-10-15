import { useLocation } from "react-router";

import type { DirectoryMember, DirectoryRole } from "./types";

const ROLE_FALLBACK_NAMES: Record<DirectoryRole, string> = {
  hacker: "Hacker",
  organizer: "Organizer",
  sponsor: "Sponsor",
};

/** Falls back to the role, since sponsors and organizers have no application first name. */
export function memberName(m: DirectoryMember): string {
  return m.display_name || m.first_name || ROLE_FALLBACK_NAMES[m.role];
}

/** The badge on organizer and sponsor cards; hackers have none. */
export function memberBadge(m: DirectoryMember): string | null {
  if (m.role === "organizer") return "Organizer";
  if (m.role === "sponsor")
    return m.company ? `Sponsor · ${m.company}` : "Sponsor";
  return null;
}

/**
 * The members a directory page asks for. Your own card opens the first page
 * when it shows, so every page after it shifts back one to stay whole rows.
 */
export function directoryWindow(
  page: number,
  size: number,
  withMe: boolean,
): { offset: number; limit: number } {
  const shift = withMe ? 1 : 0;
  return page === 0
    ? { offset: 0, limit: size - shift }
    : { offset: page * size - shift, limit: size };
}

/** Sponsors use the directory inside their own portal. */
export function useDirectoryBase(): string {
  const { pathname } = useLocation();
  return pathname.startsWith("/sponsor")
    ? "/sponsor/directory"
    : "/app/directory";
}

export function memberInitials(m: DirectoryMember): string {
  return memberName(m)
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}

// Renamed from the old swipe-up Scroll intro, so everyone sees the new gestures once.
const SEEN_KEY = "harp-explore-intro-seen";

// Per device: Explore only exists on phones, so a desktop visit doesn't count.
export function exploreIntroSeen(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === "1";
  } catch {
    return true;
  }
}

/** Also called when the tour starts, which covers the same ground. */
export function markExploreIntroSeen() {
  try {
    localStorage.setItem(SEEN_KEY, "1");
  } catch {
    // Private mode: it shows again next visit, which is harmless.
  }
}
