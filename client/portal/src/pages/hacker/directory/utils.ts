import type { DirectoryMember, DirectoryPace, DirectoryTab } from "./types";

export function memberName(m: DirectoryMember): string {
  return m.display_name || m.first_name || "Hacker";
}

export function memberInitials(m: DirectoryMember): string {
  return memberName(m)
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}

export interface DirectoryFilters {
  query: string;
  interests: string[];
  paces: DirectoryPace[];
  /** How many more teammates they want (0-3); empty means any. */
  teammates: number[];
  tab: DirectoryTab;
}

function inTab(m: DirectoryMember, tab: DirectoryTab): boolean {
  if (tab === "requests") return m.connection?.status === "pending";
  if (tab === "connections") return m.connection?.status === "accepted";
  return true;
}

/** Search matches name, pronouns, skills and interests. */
export function filterMembers(
  members: DirectoryMember[],
  { query, interests, paces, teammates, tab }: DirectoryFilters,
): DirectoryMember[] {
  const q = query.trim().toLowerCase();
  return members.filter((m) => {
    if (!inTab(m, tab)) return false;
    if (paces.length && (!m.pace || !paces.includes(m.pace))) return false;
    if (
      teammates.length &&
      (m.teammates_wanted == null || !teammates.includes(m.teammates_wanted))
    )
      return false;
    if (interests.length && !interests.some((i) => m.interests.includes(i)))
      return false;
    if (!q) return true;
    return [memberName(m), m.pronouns ?? "", ...m.skills, ...m.interests]
      .join(" ")
      .toLowerCase()
      .includes(q);
  });
}

/** Incoming requests waiting on you. */
export function incomingRequests(members: DirectoryMember[]): number {
  return members.filter(
    (m) => m.connection?.status === "pending" && !m.connection.outgoing,
  ).length;
}

// FNV-1a: a small, stable string hash.
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Shuffles by a per-session seed, so the same people aren't always on top
 * but the order holds still while you browse. Each member's place depends
 * only on the seed and their id, so loading more data doesn't reshuffle.
 */
export function seededShuffle<T extends { user_id: string }>(
  items: T[],
  seed: string,
): T[] {
  return items
    .map((item) => ({ item, key: hash(seed + item.user_id) }))
    .sort((a, b) => a.key - b.key)
    .map(({ item }) => item);
}
