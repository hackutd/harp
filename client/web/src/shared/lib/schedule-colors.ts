import type { ScheduleTag } from "@/types";

export interface TagColor {
  color: string;
  /** Text colour that stays legible on a solid `color` fill. */
  ink: string;
  label: string;
}

// Preset tag colors, in picker order. The keys are what the API stores and
// must match the oneof list in cmd/api/schedule_tags.go. The five original
// schedule categories keep main's shared palette (the --portal-* colors).
export const TAG_PALETTE = {
  red: { color: "var(--portal-red)", ink: "#ffffff", label: "Red" },
  orange: { color: "var(--portal-orange)", ink: "#000000", label: "Orange" },
  yellow: { color: "#fde047", ink: "#000000", label: "Yellow" },
  green: { color: "var(--portal-green)", ink: "#000000", label: "Green" },
  mint: { color: "#5eead4", ink: "#000000", label: "Mint" },
  sky: { color: "#93c5fd", ink: "#000000", label: "Sky" },
  blue: { color: "var(--portal-blue)", ink: "#000000", label: "Blue" },
  lavender: { color: "#c4b5fd", ink: "#000000", label: "Lavender" },
  purple: { color: "var(--portal-purple)", ink: "#000000", label: "Purple" },
  pink: { color: "#f9a8d4", ink: "#000000", label: "Pink" },
  brown: { color: "#c08457", ink: "#000000", label: "Brown" },
  gray: { color: "var(--portal-neutral)", ink: "#000000", label: "Gray" },
} satisfies Record<string, TagColor>;

export type TagColorKey = keyof typeof TAG_PALETTE;

export const TAG_COLOR_KEYS = Object.keys(TAG_PALETTE) as TagColorKey[];

export const FALLBACK_TAG_COLOR: TagColor = {
  ...TAG_PALETTE.gray,
  label: "Other",
};

export function paletteColor(key: string | undefined): TagColor {
  return TAG_PALETTE[key as TagColorKey] ?? FALLBACK_TAG_COLOR;
}

/** The first of an event's tags that is a defined schedule tag. */
export function findScheduleTag(
  tags: string[],
  scheduleTags: ScheduleTag[],
): ScheduleTag | undefined {
  for (const tag of tags) {
    const lower = tag.toLowerCase();
    const match = scheduleTags.find((t) => t.name.toLowerCase() === lower);
    if (match) return match;
  }
  return undefined;
}

export function tagColor(
  tags: string[],
  scheduleTags: ScheduleTag[],
): TagColor {
  return paletteColor(findScheduleTag(tags, scheduleTags)?.color);
}

export function withAlpha(color: string, alpha: number): string {
  const percentage = Math.round(Math.min(1, Math.max(0, alpha)) * 100);
  return `color-mix(in srgb, ${color} ${percentage}%, transparent)`;
}
