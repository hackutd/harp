import { IconCrown, IconSparkles } from "@tabler/icons-react";

import { cn } from "@/shared/lib/utils";

type TierStyle = {
  label: (tier: string) => string;
  className: string;
  icon?: typeof IconCrown;
  /** A highlight sweeping across the badge, as its animation class. */
  shine?: string;
};

const ranked = (tier: string) => `${tier} sponsor`;

const STYLES: Record<string, TierStyle> = {
  Title: {
    label: ranked,
    icon: IconCrown,
    shine: "group-hover/tier:animate-[tier-shine_2.5s_ease-in-out_infinite]",
    className:
      "bg-[linear-gradient(135deg,#7A4B00,#E8B523_30%,#FFF1A8_50%,#E8B523_70%,#7A4B00)] px-3 text-[#3B2300] shadow-[0_0_14px_rgb(232_181_35/0.6)] ring-1 ring-[#FFE27A]",
  },
  Platinum: {
    label: ranked,
    icon: IconSparkles,
    shine: "group-hover/tier:animate-[tier-shine_2.5s_ease-in-out_infinite]",
    className:
      // Silvery teal, lighter at the top like polished metal.
      "bg-[linear-gradient(180deg,#96DCDC,#5BB5B5_55%,#3A9494)] text-white shadow-[0_0_10px_rgb(91_181_181/0.55)] ring-1 ring-[#2F6E6E]/70 [text-shadow:0_1px_2px_rgb(0_0_0/0.4)]",
  },
  Gold: {
    label: ranked,
    className: "bg-[linear-gradient(135deg,#B8860B,#D4A017)] text-white",
  },
  Silver: {
    label: ranked,
    className: "bg-[linear-gradient(135deg,#6B7280,#9CA3AF)] text-white",
  },
  Bronze: {
    label: ranked,
    className: "bg-[linear-gradient(135deg,#8C5A2B,#B87333)] text-white",
  },
  "Other Sponsors": { label: () => "Sponsor", className: "" },
  // In-kind sponsors: food, drinks, swag, or services rather than money.
  "Also Thanking": { label: () => "Supporter", className: "" },
};

// Other Sponsors, Also Thanking, and any tier added later.
const OTHER = "bg-blue-600 text-white";

// Liquid glass on every badge, behind the text (the badge isolates, so -z-10
// sits above its fill): a glossy top half with a bright rim, and a soft
// shade along the bottom for depth.
const GLOSS = cn(
  "isolate",
  "before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:-z-10 before:h-1/2 before:rounded-t-full before:bg-linear-to-b before:from-white/60 before:to-white/10 before:shadow-[inset_0_1px_0_rgb(255_255_255/0.7)]",
  "after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:-z-10 after:h-1/2 after:bg-linear-to-t after:from-black/20 after:to-transparent",
);

/**
 * The sponsor's tier, dressed up the higher it ranks; nothing when unset.
 * `exactName` shows the tier as configured (admin tables) instead of the
 * sponsor-facing label.
 */
export function SponsorTierBadge({
  tier,
  exactName = false,
  className,
}: {
  tier: string;
  exactName?: boolean;
  className?: string;
}) {
  const name = tier.trim();
  if (!name) return null;
  const style = STYLES[name];
  const Icon = style?.icon;

  return (
    <span
      className={cn(
        "group/tier relative inline-flex items-center gap-1 overflow-hidden rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap",
        GLOSS,
        style?.className || OTHER,
        className,
      )}
    >
      {Icon && <Icon aria-hidden className="size-3.5" strokeWidth={2} />}
      {style && !exactName ? style.label(name) : name}
      {style?.shine && (
        <span
          aria-hidden
          className={cn(
            // Hidden until hovered, then sweeps across. (Hidden by opacity:
            // a translate would add to the keyframes' transform.)
            "pointer-events-none absolute inset-0 bg-[linear-gradient(110deg,transparent_30%,rgb(255_255_255/0.75)_50%,transparent_70%)] opacity-0 group-hover/tier:opacity-100 motion-reduce:hidden",
            style.shine,
          )}
        />
      )}
    </span>
  );
}
