import {
  Fragment,
  type MouseEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { Popover, PopoverAnchor } from "@/components/ui/popover";
import { getLocalTimeZoneLabel, toDateKey } from "@/shared/lib/datetime";
import { tagColor } from "@/shared/lib/schedule-colors";
import { cn } from "@/shared/lib/utils";
import type { ScheduleTag } from "@/types";

import {
  BAR_PX,
  DAY_LABEL_PX,
  HOUR_PX,
  LANE_PX,
  PX_PER_MINUTE,
  ROW_PAD_PX,
} from "../constants";
import {
  layoutDayLanes,
  toDaySegments,
} from "../mappers/mapScheduleItemsToGrid";
import type {
  ScheduleComposerSession,
  ScheduleDaySegment,
  ScheduleItem,
} from "../types";
import { formatDayHeader, MINUTES_PER_DAY } from "../utils";
import { ScheduleEventBlock } from "./grid/ScheduleEventBlock";

const DRAFT_ID = "__draft__";
const TIMELINE_PX = MINUTES_PER_DAY * PX_PER_MINUTE;
// The event card's width (w-64). A bar no wider keeps the card under its start.
const CARD_PX = 256;
// 12 AM sits on the day column's edge, so only 1 AM to 11 PM get labels.
const HOURS = Array.from({ length: 23 }, (_, index) => index + 1);
// Solid hour lines over fainter half-hour lines. Each line closes its period
// (the last pixel before the hour) so none doubles the day column's border.
const TRACK_LINES = [
  `repeating-linear-gradient(to right, transparent 0 ${HOUR_PX - 1}px, var(--border) ${HOUR_PX - 1}px ${HOUR_PX}px)`,
  `repeating-linear-gradient(to right, transparent 0 ${HOUR_PX / 2 - 1}px, color-mix(in oklab, var(--border) 45%, transparent) ${HOUR_PX / 2 - 1}px ${HOUR_PX / 2}px)`,
].join(", ");

function barStyle(segment: ScheduleDaySegment, lane: number) {
  return {
    left: segment.startMinute * PX_PER_MINUTE + 1,
    width: Math.max(
      (segment.endMinute - segment.startMinute) * PX_PER_MINUTE - 2,
      6,
    ),
    top: ROW_PAD_PX + lane * LANE_PX,
    height: BAR_PX,
  };
}

function formatHourLabel(hour: number) {
  return `${hour % 12 || 12} ${hour < 12 ? "AM" : "PM"}`;
}

type ScheduleGridProps = {
  scheduleDays: Date[];
  scheduleItems: ScheduleItem[];
  scheduleTags: ScheduleTag[];
  composerSession: ScheduleComposerSession | null;
  onSelectExistingEvent: (item: ScheduleItem) => void;
  onEventHoverStart: (item: ScheduleItem) => void;
  onEventHoverEnd: () => void;
  /**
   * Called with the slot double-clicked on a day's track.
   * Omitted when the admin can't edit the schedule.
   */
  onAddEvent?: (slot?: { dayIndex: number; startMinute: number }) => void;
  onCloseComposer: () => void;
  /** The timeline's scroll container, so the page can jump to a day. */
  scrollRef: RefObject<HTMLDivElement | null>;
  /** The event card's PopoverContent; it opens beside the event's bar. */
  composer?: ReactNode;
  /** The hacker schedule: bars open a details card, not an editor. */
  readOnly?: boolean;
  /**
   * The unfiltered events, which set each day's height so filtering never
   * resizes the rows. Defaults to the events shown.
   */
  sizingItems?: ScheduleItem[];
};

export function ScheduleGrid({
  scheduleDays,
  scheduleItems,
  scheduleTags,
  composerSession,
  onSelectExistingEvent,
  onEventHoverStart,
  onEventHoverEnd,
  onAddEvent,
  onCloseComposer,
  scrollRef,
  composer,
  readOnly = false,
  sizingItems,
}: ScheduleGridProps) {
  const anchorRef = useRef<HTMLDivElement>(null);
  // Where the pointer entered or clicked a bar. A bar wider than the card
  // opens it there instead of at its start, which may be off-screen.
  const [pointer, setPointer] = useState<{
    itemID: string;
    dayIndex: number;
    x: number;
  } | null>(null);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);

  // Open on the morning, as the vertical calendar used to.
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollLeft = 8 * HOUR_PX;
  }, [scrollRef]);

  // A new event from the sidebar may be off-screen; bring it into view so
  // the card opens beside it. A clicked or double-clicked spot is already
  // visible, so the grid stays put.
  const keepScrollRef = useRef(false);
  const createSessionID =
    composerSession?.mode === "create" ? composerSession.sessionID : null;
  useEffect(() => {
    if (createSessionID === null) return;
    if (keepScrollRef.current) {
      keepScrollRef.current = false;
      return;
    }
    anchorRef.current?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [createSessionID]);

  const rows = useMemo(() => {
    const items =
      composerSession?.mode === "create"
        ? [
            ...scheduleItems,
            {
              id: DRAFT_ID,
              dayIndex: composerSession.dayIndex,
              startMinute: composerSession.startMinute,
              endMinute: composerSession.endMinute,
              title: "New event",
              location: "",
              details: "",
              tags: [],
            },
          ]
        : scheduleItems;
    const segments = items.flatMap(toDaySegments);
    return scheduleDays.map((_, dayIndex) =>
      layoutDayLanes(segments.filter((s) => s.dayIndex === dayIndex)),
    );
  }, [composerSession, scheduleDays, scheduleItems]);

  const sizingLaneCounts = useMemo(() => {
    if (!sizingItems) return null;
    const segments = sizingItems.flatMap(toDaySegments);
    return scheduleDays.map(
      (_, dayIndex) =>
        layoutDayLanes(segments.filter((s) => s.dayIndex === dayIndex))
          .laneCount,
    );
  }, [scheduleDays, sizingItems]);

  const pointAt = (
    event: MouseEvent<HTMLDivElement>,
    dayIndex: number,
    click: boolean,
  ) => {
    // A keyboard click has no pointer position; the card keeps the bar's start.
    if (click && event.detail === 0) return;
    const itemID = (event.target as Element)
      .closest("[data-event-id]")
      ?.getAttribute("data-event-id");
    if (!itemID) return;
    if (!click) {
      // A pinned card stays put while the pointer roams; only a click moves it.
      if (composerSession?.pinned) return;
      // Moving across a bar's own text keeps the spot it entered at.
      if (itemID === pointer?.itemID && dayIndex === pointer.dayIndex) return;
    }
    setPointer({
      itemID,
      dayIndex,
      x: event.clientX - event.currentTarget.getBoundingClientRect().left,
    });
  };

  const anchorItemID = composerSession
    ? composerSession.mode === "create"
      ? DRAFT_ID
      : composerSession.itemID
    : null;
  const todayKey = toDateKey(now);
  const todayIndex = scheduleDays.findIndex(
    (day) => toDateKey(day) === todayKey,
  );
  const timeZone = getLocalTimeZoneLabel(now);
  const nowLeft = (now.getHours() * 60 + now.getMinutes()) * PX_PER_MINUTE;

  return (
    <Popover
      open={composerSession !== null}
      onOpenChange={(open) => !open && onCloseComposer()}
    >
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto">
        <div
          className="select-none"
          style={{ width: DAY_LABEL_PX + TIMELINE_PX }}
        >
          <div
            data-hour-header
            className="bg-background sticky top-0 z-40 flex border-b"
          >
            <div
              className="bg-background sticky left-0 z-10 flex shrink-0 items-center justify-center border-r py-1.5"
              style={{ width: DAY_LABEL_PX }}
            >
              <span
                className="text-muted-foreground text-xs font-medium"
                title={`Times are shown in your local timezone (${timeZone.iana})`}
              >
                {timeZone.abbrev || timeZone.iana}
              </span>
            </div>
            <div className="relative" style={{ width: TIMELINE_PX }}>
              {HOURS.map((hour) => (
                <span
                  key={hour}
                  className="text-muted-foreground absolute top-1/2 -translate-x-1/2 -translate-y-1/2 text-xs whitespace-nowrap"
                  // Centered on the hour's 1px line, the pixel before it.
                  style={{ left: hour * HOUR_PX - 0.5 }}
                >
                  {formatHourLabel(hour)}
                </span>
              ))}
            </div>
          </div>

          {scheduleDays.map((day, dayIndex) => {
            const { placed, laneCount } = rows[dayIndex];
            const isToday = dayIndex === todayIndex;
            return (
              <div
                key={day.toISOString()}
                data-day-index={dayIndex}
                className="flex border-b"
              >
                <div
                  className={cn(
                    "bg-background sticky left-0 z-30 shrink-0 border-r px-3 py-2 text-xs font-medium",
                    isToday && "text-red-400",
                  )}
                  style={{ width: DAY_LABEL_PX }}
                >
                  {formatDayHeader(day)}
                </div>
                <div
                  className="relative"
                  style={{
                    width: TIMELINE_PX,
                    height:
                      ROW_PAD_PX * 2 +
                      Math.max(
                        laneCount,
                        sizingLaneCounts?.[dayIndex] ?? 0,
                        1,
                      ) *
                        LANE_PX -
                      (LANE_PX - BAR_PX),
                    backgroundImage: TRACK_LINES,
                  }}
                  onPointerOver={(event) => pointAt(event, dayIndex, false)}
                  onClickCapture={(event) => pointAt(event, dayIndex, true)}
                  onDoubleClick={
                    onAddEvent
                      ? (event) => {
                          // Only the empty track; bars handle their own clicks.
                          if (event.target !== event.currentTarget) return;
                          const minute =
                            (event.clientX -
                              event.currentTarget.getBoundingClientRect()
                                .left) /
                            PX_PER_MINUTE;
                          keepScrollRef.current = true;
                          onAddEvent({
                            dayIndex,
                            startMinute: Math.floor(minute / 15) * 15,
                          });
                        }
                      : undefined
                  }
                >
                  {placed.map(({ segment, lane }) => {
                    const style = barStyle(segment, lane);
                    const fromPointer = pointer?.itemID === segment.item.id;
                    const isAnchor =
                      segment.item.id === anchorItemID &&
                      segment.dayIndex ===
                        (fromPointer
                          ? pointer.dayIndex
                          : segment.item.dayIndex);
                    return (
                      <Fragment key={segment.item.id}>
                        {segment.item.id === DRAFT_ID ? (
                          <div
                            className="border-primary bg-primary/15 text-primary absolute z-10 flex items-center rounded-md border border-dashed px-1.5 text-[11px] font-medium"
                            style={style}
                          >
                            <span className="truncate">New event</span>
                          </div>
                        ) : (
                          <ScheduleEventBlock
                            segment={segment}
                            color={tagColor(segment.item.tags, scheduleTags)}
                            style={style}
                            selected={
                              composerSession?.pinned === true &&
                              segment.item.id === anchorItemID
                            }
                            onSelectExistingEvent={onSelectExistingEvent}
                            onHoverStart={onEventHoverStart}
                            onHoverEnd={onEventHoverEnd}
                            readOnly={readOnly}
                          />
                        )}
                        {isAnchor ? (
                          <PopoverAnchor asChild>
                            <div
                              ref={anchorRef}
                              aria-hidden
                              className="pointer-events-none absolute"
                              style={
                                fromPointer && style.width > CARD_PX
                                  ? { ...style, left: pointer.x, width: 1 }
                                  : style
                              }
                            />
                          </PopoverAnchor>
                        ) : null}
                      </Fragment>
                    );
                  })}

                  {/* Now line — thick on today, thin on the days above it up
                      to the hour row, reaching over each row's bottom border. */}
                  {dayIndex <= todayIndex ? (
                    <div
                      aria-hidden
                      className={cn(
                        "pointer-events-none absolute z-[25] -translate-x-1/2 bg-red-400",
                        isToday
                          ? "inset-y-0 w-[3px] rounded-full"
                          : "top-0 -bottom-px w-px opacity-55",
                      )}
                      style={{ left: nowLeft }}
                    />
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      {composer}
    </Popover>
  );
}
