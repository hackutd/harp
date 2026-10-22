import { useEffect, useMemo, useRef } from "react";

import { HackathonDatesSummary } from "@/pages/admin/schedule/components/HackathonDatesForm";
import { ScheduleCalendarToggle } from "@/pages/admin/schedule/components/ScheduleCalendarToggle";
import { ScheduleGrid } from "@/pages/admin/schedule/components/ScheduleGrid";
import { ScheduleSidebar } from "@/pages/admin/schedule/components/ScheduleSidebar";
import { useScheduleCalendar } from "@/pages/admin/schedule/hooks/useScheduleCalendar";
import { useScheduleEventCard } from "@/pages/admin/schedule/hooks/useScheduleEventCard";
import { mapScheduleItemsToGrid } from "@/pages/admin/schedule/mappers/mapScheduleItemsToGrid";
import { cn } from "@/shared/lib/utils";
import type { ScheduleItem, ScheduleTag } from "@/types";

import { formatMonthTitle, type ScheduleDay } from "../utils";
import { ScheduleEventCard } from "./ScheduleEventCard";
import {
  ScheduleFilterMenu,
  type ScheduleFilterOption,
} from "./ScheduleFilterMenu";

type DesktopScheduleProps = {
  /** Events left after the tag filter. */
  items: ScheduleItem[];
  /** Every event, so the rows keep their height while filtering. */
  allItems: ScheduleItem[];
  days: ScheduleDay[];
  startDate: string | null;
  endDate: string | null;
  scheduleTags: ScheduleTag[];
  filterOptions: ScheduleFilterOption[];
  selectedTags: Set<string>;
  onToggleTag: (key: string) => void;
  /** A notification link's event, opened once on arrival. */
  linkedEventId: string | null;
};

/** The admin timeline, read-only: days as rows, hours across. */
export function DesktopSchedule({
  items,
  allItems,
  days,
  startDate,
  endDate,
  scheduleTags,
  filterOptions,
  selectedTags,
  onToggleTag,
  linkedEventId,
}: DesktopScheduleProps) {
  const scheduleDays = useMemo(() => days.map((day) => day.date), [days]);
  const gridItems = useMemo(
    () => mapScheduleItemsToGrid(items, scheduleDays),
    [items, scheduleDays],
  );
  const allGridItems = useMemo(
    () => mapScheduleItemsToGrid(allItems, scheduleDays),
    [allItems, scheduleDays],
  );

  const {
    composerSession,
    clearHoverTimer,
    closeComposer,
    selectEvent,
    hoverStart,
    hoverEnd,
    pin,
  } = useScheduleEventCard(true);

  const gridScrollRef = useRef<HTMLDivElement>(null);
  const calendar = useScheduleCalendar(gridScrollRef);

  // The page scrolls the linked bar into view; this opens its card.
  const linkedOpened = useRef(false);
  useEffect(() => {
    if (linkedOpened.current) return;
    linkedOpened.current = true;
    const item = gridItems.find((candidate) => candidate.id === linkedEventId);
    if (item) selectEvent(item);
  }, [gridItems, linkedEventId, selectEvent]);

  const sidebarProps = {
    scheduleDays,
    selectedDayIndex: calendar.selectedDayIndex,
    onSelectDay: calendar.jumpToDay,
    scheduleTags,
    tagFilter: { selected: selectedTags, onToggle: onToggleTag },
    lockMonths: true,
  };

  return (
    <div className="flex h-svh min-h-0">
      {calendar.calendarOpen && (
        <aside
          className={cn(
            calendar.sidebarTone,
            "w-64 shrink-0 overflow-auto border-r bg-sidebar",
          )}
        >
          <ScheduleSidebar
            {...sidebarProps}
            footer={
              <HackathonDatesSummary startDate={startDate} endDate={endDate} />
            }
          />
        </aside>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Same height as the sidebar header so the bottom lines meet. */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b px-4 py-3">
          <div className="flex min-h-8 items-center gap-2">
            <ScheduleCalendarToggle
              calendar={calendar}
              sidebarProps={sidebarProps}
            />
            <h1 className="text-lg font-bold">{formatMonthTitle(days)}</h1>
          </div>
          <ScheduleFilterMenu
            options={filterOptions}
            selected={selectedTags}
            onToggle={onToggleTag}
            className="size-8"
          />
        </div>

        <ScheduleGrid
          readOnly
          scheduleDays={scheduleDays}
          scheduleItems={gridItems}
          sizingItems={allGridItems}
          scheduleTags={scheduleTags}
          composerSession={composerSession}
          onSelectExistingEvent={selectEvent}
          onEventHoverStart={hoverStart}
          onEventHoverEnd={hoverEnd}
          onCloseComposer={closeComposer}
          scrollRef={gridScrollRef}
          composer={
            composerSession ? (
              <ScheduleEventCard
                key={composerSession.sessionID}
                session={composerSession}
                scheduleDays={scheduleDays}
                scheduleTags={scheduleTags}
                onClose={closeComposer}
                onPin={pin}
                onHoverEnter={clearHoverTimer}
                onHoverLeave={hoverEnd}
              />
            ) : null
          }
        />
      </div>
    </div>
  );
}
