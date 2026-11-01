import { format } from "date-fns";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";

import { Skeleton } from "@/components/ui/skeleton";
import { editSessionFor } from "@/pages/admin/schedule/hooks/useScheduleEventCard";
import { mapScheduleItemsToGrid } from "@/pages/admin/schedule/mappers/mapScheduleItemsToGrid";
import { useIsMobile } from "@/shared/hooks";
import { getLocalParts, getLocalTimeZoneLabel } from "@/shared/lib/datetime";
import {
  FALLBACK_TAG_COLOR,
  findScheduleTag,
  paletteColor,
  TAG_PALETTE,
  tagColor,
  withAlpha,
} from "@/shared/lib/schedule-colors";
import { cn } from "@/shared/lib/utils";
import type { ScheduleItem, ScheduleTag } from "@/types";

import { getSchedule, getScheduleDateRange, getScheduleTags } from "./api";
import { DesktopSchedule } from "./components/DesktopSchedule";
import { ScheduleEventCard } from "./components/ScheduleEventCard";
import { ScheduleFilterMenu } from "./components/ScheduleFilterMenu";
import { ScheduleTipHost } from "./components/ScheduleTipHost";
import {
  type DayEvent,
  enumerateDays,
  formatClock,
  formatHourLabel,
  formatMonthTitle,
  HOURS_IN_DAY,
  layoutDayEvents,
  type PositionedEvent,
  type ScheduleDay,
  toDayEvent,
} from "./utils";

const HOUR_PX = 56;
const GRID_HEIGHT = HOURS_IN_DAY * HOUR_PX;
const MIN_EVENT_PX = 24;

// Hour separators drawn at the *bottom* of each cell rather than the top, so
// the first line lands one hour down instead of at y=0 — the sticky header's
// bottom border already provides the top boundary, and drawing over it would
// make the very top line read as double-thick.
const GRID_LINE_COLOR = "color-mix(in srgb, var(--hacker-ink) 8%, transparent)";
const HOUR_LINES = `repeating-linear-gradient(to bottom, transparent 0, transparent ${HOUR_PX - 1}px, ${GRID_LINE_COLOR} ${HOUR_PX - 1}px, ${GRID_LINE_COLOR} ${HOUR_PX}px)`;

function eventFilterKey(
  item: ScheduleItem,
  scheduleTags: ScheduleTag[],
): string {
  return (
    findScheduleTag(item.tags ?? [], scheduleTags)?.name.toLowerCase() ??
    "other"
  );
}

/**
 * Overlapping events split the column into equal slices, one per lane in
 * their cluster: two overlaps take half each, three a third each. The 2px
 * inset keeps neighbouring cards from touching.
 */
function laneBox(lane: number, laneCount: number) {
  return {
    left: `calc(100% * ${lane} / ${laneCount})`,
    width: `calc(100% / ${laneCount} - 2px)`,
  };
}

export default function SchedulePage() {
  const [items, setItems] = useState<ScheduleItem[]>([]);
  const [startDate, setStartDate] = useState<string | null>(null);
  const [endDate, setEndDate] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedTags, setSelectedTags] = useState<Set<string>>(new Set());
  // Notification links (?event=<schedule id>) open with that event selected;
  // an id that no longer exists simply resolves to no details card.
  const [searchParams] = useSearchParams();
  const linkedEventId = searchParams.get("event");
  const [selectedEventId, setSelectedEventId] = useState<string | null>(
    linkedEventId,
  );
  const [scheduleTags, setScheduleTags] = useState<ScheduleTag[]>([]);

  // The filter disc rides the day strip, but at the top of the page it lifts
  // up to sit level with the month title; once the strip pins, it snaps back
  // onto the strip's corner. `stuck` comes from a sentinel just above the
  // sticky header; `lift` is the distance between the two resting spots.
  // Both effects re-run on `isMobile`: the phone markup can mount after the
  // desktop timeline (resize, rotation) without loading changing.
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const stripRef = useRef<HTMLDivElement | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const [stuck, setStuck] = useState(false);
  const [lift, setLift] = useState(0);
  // Phones show one day at a time in a horizontal snap scroller. The white
  // circle in the strip follows the scroll position through `--day-pos`, set
  // outside React so it glides with the finger instead of jumping on settle.
  const pagerRef = useRef<HTMLDivElement | null>(null);
  const [dayIndex, setDayIndex] = useState(0);
  const [now, setNow] = useState(() => new Date());
  const isMobile = useIsMobile();

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      const [rangeRes, scheduleRes, tagsRes] = await Promise.all([
        getScheduleDateRange(controller.signal),
        getSchedule(controller.signal),
        getScheduleTags(controller.signal),
      ]);
      if (controller.signal.aborted) return;

      if (rangeRes.status === 200 && rangeRes.data) {
        setStartDate(rangeRes.data.start_date);
        setEndDate(rangeRes.data.end_date);
      }
      if (scheduleRes.status === 200 && scheduleRes.data) {
        setItems(scheduleRes.data.schedule ?? []);
      }
      if (tagsRes.status === 200 && tagsRes.data) {
        setScheduleTags(tagsRes.data.tags);
      }
      setLoading(false);
    };
    load();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);

  // Day columns come straight from the admin-configured hackathon dates.
  const days = useMemo<ScheduleDay[]>(
    () => enumerateDays(startDate, endDate),
    [startDate, endDate],
  );

  const visibleItems = useMemo(
    () =>
      selectedTags.size === 0
        ? items
        : items.filter((item) =>
            selectedTags.has(eventFilterKey(item, scheduleTags)),
          ),
    [items, scheduleTags, selectedTags],
  );

  // Bucket visible events onto their Central-time day, then lay out overlaps.
  const eventsByDay = useMemo(() => {
    const buckets = new Map<string, PositionedEvent[]>();
    const raw = new Map<string, DayEvent[]>();

    for (const item of visibleItems) {
      const placed = toDayEvent(item);
      if (!placed) continue;
      const list = raw.get(placed.dateKey) ?? [];
      list.push(placed.event);
      raw.set(placed.dateKey, list);
    }

    for (const [dateKey, list] of raw) {
      buckets.set(dateKey, layoutDayEvents(list));
    }
    return buckets;
  }, [visibleItems]);

  const filterOptions = useMemo(
    () => [
      ...scheduleTags.map((tag) => ({
        key: tag.name.toLowerCase(),
        label: tag.name,
        color: paletteColor(tag.color).color,
      })),
      { key: "other", ...FALLBACK_TAG_COLOR },
    ],
    [scheduleTags],
  );

  // The selected event in the event card's shape. Falls out automatically
  // (card closes) if a filter change hides the selected event.
  // Plain derivation — the React Compiler memoizes this for us.
  const scheduleDays = days.map((day) => day.date);
  const selectedEvent = selectedEventId
    ? mapScheduleItemsToGrid(
        visibleItems.filter((item) => item.id === selectedEventId),
        scheduleDays,
      )[0]
    : undefined;

  // Bring the linked event into view once its block has rendered.
  useEffect(() => {
    if (loading || !linkedEventId) return;
    document
      .querySelector(`[data-event-id="${CSS.escape(linkedEventId)}"]`)
      // inline: the desktop timeline scrolls sideways too.
      ?.scrollIntoView({ block: "center", inline: "center" });
  }, [loading, linkedEventId]);

  // Escape or clicking anywhere outside closes the details view. Event blocks
  // are excluded so their own click handler owns select/toggle — otherwise the
  // pointerdown-close re-renders before the click fires and re-selects.
  useEffect(() => {
    if (!selectedEventId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelectedEventId(null);
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (target?.closest("[data-event-card],[data-event-block]")) return;
      setSelectedEventId(null);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointerdown", onPointerDown);
    };
  }, [selectedEventId]);

  const nowParts = useMemo(() => getLocalParts(now), [now]);
  const localTimeZone = useMemo(() => getLocalTimeZoneLabel(), []);
  const todayIndex = useMemo(
    () => days.findIndex((day) => day.dateKey === nowParts.dateKey),
    [days, nowParts.dateKey],
  );
  const nowTop = ((nowParts.hour * 60 + nowParts.minute) / 60) * HOUR_PX;
  // Always show the now-line — its position is based on the current time of day,
  // so it stays valid even when today falls outside the hackathon date range.
  const showNow = true;

  const hours = useMemo(
    () => Array.from({ length: HOURS_IN_DAY }, (_, hour) => hour),
    [],
  );

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel) return;
    const observer = new IntersectionObserver(([entry]) =>
      setStuck(!entry.isIntersecting),
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [loading, days.length, isMobile]);

  useLayoutEffect(() => {
    if (stuck) return;
    const measure = () => {
      const title = titleRef.current;
      const strip = stripRef.current;
      if (!title || !strip) return;
      const t = title.getBoundingClientRect();
      const s = strip.getBoundingClientRect();
      setLift(s.top + s.height / 2 - (t.top + t.height / 2));
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [stuck, loading, days.length, isMobile]);

  // Open on today when it falls within the hackathon, else the first day.
  // The scroll event this fires moves the circle and the selected day.
  useLayoutEffect(() => {
    const pager = pagerRef.current;
    if (!pager) return;
    const today = getLocalParts(new Date()).dateKey;
    const start = Math.max(
      days.findIndex((day) => day.dateKey === today),
      0,
    );
    pager.scrollLeft = start * pager.clientWidth;
  }, [loading, days, isMobile]);

  const onPagerScroll = (event: React.UIEvent<HTMLDivElement>) => {
    const pager = event.currentTarget;
    const pos = pager.scrollLeft / pager.clientWidth;
    stripRef.current?.style.setProperty("--day-pos", String(pos));
    setDayIndex(Math.round(pos));
  };

  const goToDay = (index: number) => {
    const pager = pagerRef.current;
    if (!pager) return;
    pager.scrollTo({
      left: index * pager.clientWidth,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
    });
  };

  const toggleTag = (key: string) => {
    setSelectedTags((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  if (!isMobile && !loading && days.length > 0) {
    return (
      <>
        <ScheduleTipHost ready={items.length > 0} />
        <DesktopSchedule
          items={visibleItems}
          allItems={items}
          days={days}
          startDate={startDate}
          endDate={endDate}
          scheduleTags={scheduleTags}
          filterOptions={filterOptions}
          selectedTags={selectedTags}
          onToggleTag={toggleTag}
          linkedEventId={linkedEventId}
        />
      </>
    );
  }

  return (
    // On phones the grid's last (12 AM) line lands on the tab bar's top edge:
    // the bar is 4rem tall at max(1.25rem, 0.5rem + inset) from the bottom,
    // and this takes back what the layout's 6rem + inset padding adds past it.
    <div className="mx-auto max-w-2xl px-5 pt-6 max-md:mb-[max(calc(-0.75rem_-_env(safe-area-inset-bottom)),-1.5rem)] md:max-w-5xl md:px-8 md:pt-10 md:pb-8">
      <ScheduleTipHost ready={!loading && items.length > 0} />

      {/* Header */}
      <div className="flex items-center">
        <h1
          ref={titleRef}
          className="text-[26px] leading-none font-light tracking-tight text-ink"
        >
          {days.length > 0 ? formatMonthTitle(days) : "Schedule"}
        </h1>
      </div>

      {loading ? (
        <div className="mt-6 space-y-3">
          <Skeleton className="h-10 w-full rounded-2xl" />
          <Skeleton className="h-72 w-full rounded-lg" />
        </div>
      ) : days.length === 0 ? (
        <p className="pt-16 text-center text-sm font-light text-ink/65">
          The schedule hasn't been posted yet. Check back soon.
        </p>
      ) : (
        <>
          {/* Calendar grid — bleeds past the page gutter so the day column runs to the screen edge */}
          <div className="relative -mx-5 mt-3">
            <div ref={sentinelRef} aria-hidden className="h-px" />
            {/* Sticky header — day strip + column labels stay pinned on scroll */}
            <div className="sticky top-0 z-30 bg-canvas/95 pt-2 backdrop-blur-md">
              {/* Day strip — one cell per hackathon day, the shown day in a
                  white circle and today's number in red. Offset by the
                  hour-gutter width so it lines up with the columns below. */}
              <div className="flex pr-5">
                <div className="w-14 shrink-0" />
                <div
                  className="grid flex-1 gap-y-1"
                  style={{
                    gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))`,
                  }}
                >
                  {days.map((day) => (
                    <span
                      key={`${day.dateKey}-weekday`}
                      className="text-center text-[10px] font-medium text-ink/85"
                    >
                      {format(day.date, "EEEE")}
                    </span>
                  ))}
                  <div
                    ref={stripRef}
                    className={cn(
                      "relative col-span-full grid rounded-full bg-surface-2 p-1",
                      // On today the circle turns red, so its number goes white.
                      dayIndex === todayIndex
                        ? "[--day-on:#fff]"
                        : "[--day-on:#000] theme-light:[--day-on:var(--hacker-canvas)]",
                    )}
                    style={{
                      gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))`,
                    }}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "pointer-events-none absolute top-1/2 size-8 -translate-1/2 rounded-full",
                        dayIndex === todayIndex
                          ? "bg-red-400"
                          : "bg-white theme-light:bg-ink",
                      )}
                      style={{
                        left: `calc(0.25rem + (100% - 0.5rem) * (var(--day-pos, 0) + 0.5) / ${days.length})`,
                      }}
                    />
                    {days.map((day, index) => {
                      const isToday = day.dateKey === nowParts.dateKey;
                      const isSelected = index === dayIndex;
                      return (
                        <div
                          key={day.dateKey}
                          className="flex items-center justify-center"
                        >
                          <button
                            type="button"
                            onClick={() => goToDay(index)}
                            aria-label={format(day.date, "EEEE, MMMM d")}
                            aria-pressed={isSelected}
                            className={cn(
                              "relative flex size-8 items-center justify-center rounded-full text-sm outline-none focus-visible:ring-2 focus-visible:ring-ink/40",
                              isSelected ? "font-semibold" : "font-medium",
                            )}
                            // The number takes the on-circle colour only while
                            // the circle covers it, fading out within a quarter
                            // column, so it never sits dark on the grey strip.
                            style={{
                              color: `color-mix(in srgb, var(--day-on) calc(clamp(0, 1 - max(var(--day-pos, 0) - ${index}, ${index} - var(--day-pos, 0)) * 4, 1) * 100%), ${
                                isToday
                                  ? TAG_PALETTE.red.color
                                  : "color-mix(in srgb, var(--hacker-ink) 65%, transparent)"
                              })`,
                            }}
                          >
                            {format(day.date, "d")}
                          </button>
                        </div>
                      );
                    })}

                    {/* Filter toggle — a grey disc parked on the
                        right end of the strip. At the top of the page it
                        lifts to the month title; once the strip pins it
                        snaps onto the strip's corner. */}
                    <ScheduleFilterMenu
                      options={filterOptions}
                      selected={selectedTags}
                      onToggle={toggleTag}
                      className="absolute top-1/2 -right-px"
                      style={{
                        translate: `0 calc(-50% - ${stuck ? 0 : lift}px)`,
                      }}
                    />
                  </div>
                </div>
              </div>

              {/* Column header — timezone label sits in the hour gutter, on
                  the same row as the shown day's date. */}
              <div className="mt-3 flex border-y border-ink/10">
                <div className="flex w-14 shrink-0 items-end justify-end pr-2 pb-2">
                  <span className="text-[11px] font-semibold text-ink/65">
                    {localTimeZone.abbrev || localTimeZone.iana}
                  </span>
                </div>
                <div className="min-w-0 flex-1 border-l border-ink/10 px-2 py-2 text-center">
                  <span className="block truncate text-xs font-semibold text-ink">
                    {format(
                      days[Math.min(dayIndex, days.length - 1)].date,
                      "EEEE – MMM d",
                    )}
                  </span>
                </div>
              </div>
            </div>

            {/* Body — hour gutter + day columns */}
            <div className="relative flex" style={{ height: GRID_HEIGHT }}>
              {/* Hour axis */}
              <div className="relative w-14 shrink-0">
                {hours.map((hour) => {
                  const { value, suffix } = formatHourLabel(hour);
                  return (
                    <span
                      key={hour}
                      className={cn(
                        "absolute right-2 text-[11px] font-light text-ink/65",
                        hour !== 0 && "-translate-y-1/2",
                      )}
                      style={{ top: hour * HOUR_PX }}
                    >
                      {value}
                      <span className="ml-0.5 text-[8px] text-ink/65">
                        {suffix}
                      </span>
                    </span>
                  );
                })}

                {showNow && (
                  <span
                    className="absolute right-0 z-20 -translate-y-1/2 rounded-sm bg-red-400 px-1.5 py-0.5 text-[10px] font-semibold text-white tabular-nums"
                    style={{ top: nowTop }}
                  >
                    {formatClock(nowParts.hour, nowParts.minute)}
                  </span>
                )}
              </div>

              {/* Day columns — one full-width page per day; swipe between
                  them. */}
              <div
                ref={pagerRef}
                onScroll={onPagerScroll}
                className="flex min-w-0 flex-1 snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              >
                {days.map((day, columnIndex) => {
                  const isToday = columnIndex === todayIndex;
                  const dayEvents = eventsByDay.get(day.dateKey) ?? [];
                  return (
                    <div
                      key={day.dateKey}
                      className="relative w-full shrink-0 snap-start border-l border-ink/10"
                      style={{ backgroundImage: HOUR_LINES }}
                    >
                      {dayEvents.map((positioned) => {
                        const { item, startMin, endMin, lane, laneCount } =
                          positioned;
                        const top = (startMin / 60) * HOUR_PX;
                        const height = Math.max(
                          MIN_EVENT_PX,
                          ((endMin - startMin) / 60) * HOUR_PX,
                        );
                        const color = tagColor(item.tags ?? [], scheduleTags);
                        const isSelected = item.id === selectedEventId;
                        return (
                          <div
                            key={item.id}
                            data-event-block
                            data-event-id={item.id}
                            role="button"
                            tabIndex={0}
                            aria-label={`View details for ${item.event_name}`}
                            onClick={() =>
                              setSelectedEventId((prev) =>
                                prev === item.id ? null : item.id,
                              )
                            }
                            onKeyDown={(event) => {
                              if (event.key === "Enter" || event.key === " ") {
                                event.preventDefault();
                                setSelectedEventId((prev) =>
                                  prev === item.id ? null : item.id,
                                );
                              }
                            }}
                            className={cn(
                              "absolute cursor-pointer",
                              isSelected && "z-20",
                            )}
                            style={{ top, height, ...laneBox(lane, laneCount) }}
                          >
                            {/* Dark accent bar — rounded on its own left corners */}
                            <div
                              className="absolute inset-y-0 left-0 w-[5px]"
                              style={{
                                backgroundColor: color.color,
                                borderRadius: "5px 0 0 5px",
                              }}
                            />
                            {/* Light fill — square against the bar, rounded on the
                              right. Goes solid with white text while selected. */}
                            <div
                              className="absolute inset-y-0 left-[5px] right-0 overflow-hidden rounded-r-sm px-2 py-1 transition-colors"
                              style={{
                                backgroundColor: isSelected
                                  ? color.color
                                  : // Tint over the canvas, mostly opaque: readable
                                    // on top, the card beneath faintly shows.
                                    withAlpha(
                                      `color-mix(in srgb, ${color.color} 18%, var(--hacker-canvas))`,
                                      0.9,
                                    ),
                                color: isSelected ? color.ink : undefined,
                              }}
                            >
                              <p
                                className={cn(
                                  "truncate text-[11px] leading-tight font-medium",
                                  !isSelected && "text-ink/85",
                                )}
                              >
                                {item.event_name}
                              </p>
                              {item.location && height > 34 && (
                                <p
                                  className={cn(
                                    "mt-0.5 truncate text-[10px] leading-tight font-light",
                                    isSelected ? "opacity-80" : "text-ink/65",
                                  )}
                                >
                                  {item.location}
                                </p>
                              )}
                            </div>
                          </div>
                        );
                      })}

                      {/* Now line — thin across every day, thick on today. It
                        reaches 1px left over the day divider and sits above
                        events, below the sticky header (z-30). */}
                      {showNow && (
                        <div
                          className="pointer-events-none absolute right-0 -left-px z-[25] -translate-y-1/2"
                          style={{ top: nowTop }}
                        >
                          <div
                            className={cn(
                              "bg-red-400",
                              isToday
                                ? "h-[3px] rounded-full"
                                : "h-px opacity-55",
                            )}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Event details — a bottom sheet just above the bottom tab
                  bar (fixed bottom-4 + ~4.5rem tall). */}
              {selectedEvent && (
                <div
                  data-event-card
                  className="fixed inset-x-4 bottom-[5.5rem] z-50"
                >
                  <ScheduleEventCard
                    key={selectedEvent.id}
                    session={editSessionFor(selectedEvent, 0, true, true)}
                    scheduleDays={scheduleDays}
                    scheduleTags={scheduleTags}
                    onClose={() => setSelectedEventId(null)}
                    sheetClassName="bg-surface-2/80 backdrop-blur-md"
                  />
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
