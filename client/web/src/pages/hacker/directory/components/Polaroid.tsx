import { IconEyeOff, IconUsers } from "@tabler/icons-react";
import { memo } from "react";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/shared/lib/utils";

import { paceLevel, teammatesLabel } from "../constants";
import type { DirectoryMember } from "../types";
import { memberBadge, memberInitials, memberName } from "../utils";

interface PolaroidProps {
  member: DirectoryMember;
  size?: "card" | "full";
  /** Small corner tag, e.g. "Connected". */
  tag?: string;
  /** Others can't see this card: fade it and mark the tag with a crossed-out eye. */
  faded?: boolean;
  className?: string;
  /**
   * Be as large as fits in the nearest size container (container-type: size),
   * keeping the photo's 4:5 like the grid.
   */
  fill?: boolean;
}

/**
 * One member as a polaroid: their photo with name, pronouns and pace (or an
 * organizer's or sponsor's title) written below, and a badge for organizers
 * and sponsors.
 */
export const Polaroid = memo(function Polaroid({
  member,
  size = "card",
  tag,
  faded = false,
  className,
  fill = false,
}: PolaroidProps) {
  const pace = paceLevel(member.pace);
  const badge = memberBadge(member);
  const full = size === "full" || fill;

  return (
    <div
      className={cn("polaroid relative", fill && "mx-auto", className)}
      // The fixed caption (h-28) and the frame's padding (0.6rem a side) make
      // the photo's 4:5 solvable from the container's height. The 9rem floor
      // stops a very short container from shrinking it to a sliver.
      style={
        fill
          ? {
              width:
                "min(100%, max(9rem, calc((100cqh - 7.6rem) * 0.8 + 1.2rem)))",
            }
          : undefined
      }
    >
      <div className="polaroid-photo relative overflow-hidden">
        {member.photo_url ? (
          <img
            src={
              full
                ? member.photo_url
                : (member.photo_thumb_url ?? member.photo_url)
            }
            alt=""
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            className={cn(
              "size-full object-cover",
              faded && "opacity-40 grayscale",
            )}
          />
        ) : (
          <span
            aria-hidden
            className={cn(
              "flex size-full items-center justify-center font-light",
              faded ? "opacity-25" : "opacity-60",
              full ? "text-6xl" : "text-4xl",
            )}
          >
            {memberInitials(member)}
          </span>
        )}
        {faded && (
          <span
            aria-label="Hidden from the directory"
            role="img"
            className="absolute inset-0 flex items-center justify-center"
          >
            <span className="flex size-12 items-center justify-center rounded-full bg-black/60 text-white">
              <IconEyeOff className="size-6" strokeWidth={1.75} />
            </span>
          </span>
        )}
        {tag && (
          <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-full bg-black/75 px-2.5 py-1 text-[11px] font-medium text-white">
            {faded && (
              <IconEyeOff className="size-3.5" strokeWidth={2} aria-hidden />
            )}
            {tag}
          </span>
        )}
        {badge && (
          <Badge className="absolute bottom-2 left-2 max-w-[calc(100%-1rem)] border-transparent bg-zinc-800/80 text-white">
            <span className="min-w-0 truncate">{badge}</span>
          </Badge>
        )}
      </div>
      <div
        className={cn(
          "text-left",
          full ? "px-1 py-4" : "px-0.5 py-3",
          fill && "h-28 overflow-hidden",
          faded && "opacity-45",
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <p
            className={cn(
              "min-w-0 truncate leading-tight font-medium",
              full ? "text-2xl" : "text-base",
            )}
          >
            {memberName(member)}
          </p>
          {member.team_name && (
            <span
              title={member.team_name}
              className={cn(
                "mt-0.5 inline-flex max-w-[45%] shrink-0 items-center gap-1 text-right opacity-70",
                full ? "text-sm" : "text-xs",
              )}
            >
              <IconUsers
                className="size-3.5 shrink-0"
                strokeWidth={1.75}
                aria-hidden
              />
              <span className="truncate">{member.team_name}</span>
            </span>
          )}
        </div>
        <p
          className={cn(
            "mt-1 flex items-center gap-1.5 truncate opacity-70",
            full ? "text-sm" : "text-xs",
          )}
        >
          {member.pronouns && <span>{member.pronouns}</span>}
          {member.pronouns && (pace || member.title) && (
            <span aria-hidden>·</span>
          )}
          {member.title && <span className="truncate">{member.title}</span>}
          {pace && (
            <span className="inline-flex items-center gap-1">
              <pace.icon className="size-3.5" strokeWidth={1.75} aria-hidden />
              {pace.label}
            </span>
          )}
          {!member.pronouns && !pace && !member.title && <span>&nbsp;</span>}
        </p>
        {/* Always a line, so cards in a grid row keep one height. */}
        <p
          className={cn(
            "mt-1 flex items-center gap-1.5 truncate opacity-70",
            full ? "text-sm" : "text-xs",
          )}
        >
          {member.teammates_wanted != null ? (
            <>
              <IconUsers
                className="size-3.5 shrink-0"
                strokeWidth={1.75}
                aria-hidden
              />
              <span className="truncate">
                {teammatesLabel(member.teammates_wanted)}
              </span>
            </>
          ) : (
            <span>&nbsp;</span>
          )}
        </p>
      </div>
    </div>
  );
});
