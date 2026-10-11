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
    // A slow, stately sweep.
    shine: "animate-[tier-shine_7s_ease-in-out_infinite]",
    className:
      "bg-[linear-gradient(135deg,#7A4B00,#E8B523_30%,#FFF1A8_50%,#E8B523_70%,#7A4B00)] px-3 text-[#3B2300] shadow-[0_0_14px_rgb(232_181_35/0.6)] ring-1 ring-[#FFE27A]",
  },
  Platinum: {
    label: ranked,
    icon: IconSparkles,
    shine: "animate-[tier-shine_7s_ease-in-out_infinite]",
    className:
      "bg-[linear-gradient(135deg,#9AA3AD,#F4F6F8_35%,#C9CFD6_55%,#FFFFFF_70%,#9AA3AD)] text-[#2B3138] shadow-[0_0_10px_rgb(200_210_220/0.7)] ring-1 ring-white/80",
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
        "relative inline-flex items-center gap-1 overflow-hidden rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap",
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
            "pointer-events-none absolute inset-0 bg-[linear-gradient(110deg,transparent_30%,rgb(255_255_255/0.75)_50%,transparent_70%)] motion-reduce:hidden",
            style.shine,
          )}
        />
      )}
    </span>
  );
}
