import type { Tone } from "../components/tones";
import type { CodePool } from "./api";

/** The pill on a code card: where the hacker stands with it. */
export function codeStanding(
  pool: CodePool,
  open = true,
): { label: string; tone: Tone } {
  if (pool.code) return { label: "Yours", tone: "success" };
  if (pool.request?.status === "pending")
    return { label: "Under review", tone: "info" };
  if (!open) return { label: "Soon", tone: "neutral" };
  if (!pool.available) return { label: "All claimed", tone: "neutral" };
  if (pool.request?.status === "rejected")
    return { label: "Not approved", tone: "danger" };
  return { label: "Available", tone: "info" };
}
