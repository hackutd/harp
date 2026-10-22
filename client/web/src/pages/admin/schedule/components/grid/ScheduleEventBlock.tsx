import { type CSSProperties, memo } from "react";

import { type TagColor, withAlpha } from "@/shared/lib/schedule-colors";
import { cn } from "@/shared/lib/utils";

import type { ScheduleDaySegment, ScheduleItem } from "../../types";
import { formatMinuteTime } from "../../utils";

type ScheduleEventBlockProps = {
  segment: ScheduleDaySegment;
  color: TagColor;
  style: CSSProperties;
  selected: boolean;
  onSelectExistingEvent: (item: ScheduleItem) => void;
  onHoverStart: (item: ScheduleItem) => void;
  onHoverEnd: () => void;
  readOnly: boolean;
};

// Same look as the hacker schedule: a dark accent bar beside a light fill that
// goes solid while selected.
export const ScheduleEventBlock = memo(function ScheduleEventBlock({
  segment,
  color,
  style,
  selected,
  onSelectExistingEvent,
  onHoverStart,
  onHoverEnd,
  readOnly,
}: ScheduleEventBlockProps) {
  const { item } = segment;

  return (
    <button
      type="button"
      aria-label={`${readOnly ? "View details for" : "Edit"} ${item.title || "Untitled"}`}
      data-event-id={item.id}
      className={cn("absolute z-10 cursor-pointer", selected && "z-20")}
      style={style}
      onClick={() => onSelectExistingEvent(item)}
      onPointerEnter={() => onHoverStart(item)}
      onPointerLeave={onHoverEnd}
    >
      <span
        className="absolute inset-y-0 left-0 w-[5px]"
        style={{
          backgroundColor: color.color,
          borderRadius: "5px 0 0 5px",
        }}
      />
      <span
        className="absolute inset-y-0 right-0 left-[5px] flex flex-col justify-center overflow-hidden rounded-r-sm px-2 text-left transition-colors"
        style={{
          backgroundColor: selected
            ? color.color
            : withAlpha(
                `color-mix(in srgb, ${color.color} 18%, var(--card))`,
                0.9,
              ),
          color: selected ? color.ink : undefined,
        }}
      >
        <span
          className={cn(
            "truncate text-[11px] leading-tight font-medium",
            !selected && "text-foreground/85",
          )}
        >
          {item.title || "Untitled"}
        </span>
        <span
          className={cn(
            "mt-0.5 truncate text-[10px] leading-tight font-light",
            selected ? "opacity-80" : "text-muted-foreground",
          )}
        >
          {formatMinuteTime(item.startMinute)} –{" "}
          {formatMinuteTime(item.endMinute)}
        </span>
        {item.location ? (
          <span
            className={cn(
              "mt-0.5 truncate text-[10px] leading-tight font-light",
              selected ? "opacity-80" : "text-muted-foreground",
            )}
          >
            {item.location}
          </span>
        ) : null}
      </span>
    </button>
  );
});
