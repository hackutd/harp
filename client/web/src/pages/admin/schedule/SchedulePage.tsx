import { IconCalendar } from "@tabler/icons-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@/components/ui/popover";
import { useSidebar } from "@/components/ui/sidebar";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useTheme } from "@/shared/hooks";
import { toDateKey } from "@/shared/lib/datetime";
import { cn } from "@/shared/lib/utils";
import { useUserStore } from "@/shared/stores";

import { ScheduleComposerPanel } from "./components/composer/ScheduleComposerPanel";
import {
  HackathonDatesForm,
  HackathonDatesSummary,
} from "./components/HackathonDatesForm";
import { ScheduleGrid } from "./components/ScheduleGrid";
import { ScheduleHeader } from "./components/ScheduleHeader";
import { ScheduleSidebar } from "./components/ScheduleSidebar";
import { useScheduleCrud } from "./hooks/useScheduleCrud";
import { useScheduleData } from "./hooks/useScheduleData";
import { useScheduleTags } from "./hooks/useScheduleTags";
import type {
  ScheduleComposerSession,
  ScheduleComposerTiming,
  ScheduleComposerValues,
  ScheduleItem,
} from "./types";

// Hover waits a beat before opening and gives the pointer time to cross from
// the bar onto the card before closing.
const HOVER_OPEN_DELAY_MS = 300;
const HOVER_CLOSE_DELAY_MS = 150;

const EMPTY_COMPOSER_VALUES: ScheduleComposerValues = {
  title: "",
  location: "",
  details: "",
  tag: "",
};

function getInitialValuesFromScheduleItem(
  item: ScheduleItem,
): ScheduleComposerValues {
  return {
    title: item.title,
    location: item.location,
    details: item.details,
    tag: item.tags[0] ?? "",
  };
}

export default function SchedulePage() {
  const {
    loading,
    schedulingEnabled,
    canEdit,
    configuredStartDate,
    configuredEndDate,
    scheduleDays,
    scheduleItems,
    setScheduleItems,
    reload,
  } = useScheduleData();

  const {
    creatingItem,
    deletingItem,
    saveScheduleItem,
    deleteScheduleItemByID,
  } = useScheduleCrud({
    scheduleDays,
    setScheduleItems,
  });

  const { scheduleTags, createTag, updateTag, deleteTag } =
    useScheduleTags(setScheduleItems);

  const [composerSession, setComposerSession] =
    useState<ScheduleComposerSession | null>(null);

  // Events other than the one open in the card that carry a tag.
  const editingItemID = composerSession?.itemID;
  const countOtherTagEvents = useCallback(
    (tagName: string) => {
      const name = tagName.toLowerCase();
      return scheduleItems.filter(
        (item) =>
          item.id !== editingItemID &&
          item.tags.some((tag) => tag.toLowerCase() === name),
      ).length;
    },
    [editingItemID, scheduleItems],
  );

  const countTagEvents = useCallback(
    (tagName: string) => {
      const name = tagName.toLowerCase();
      return scheduleItems.filter((item) =>
        item.tags.some((tag) => tag.toLowerCase() === name),
      ).length;
    },
    [scheduleItems],
  );

  const sessionCounterRef = useRef(0);
  const hoverTimerRef = useRef<number | undefined>(undefined);

  const clearHoverTimer = useCallback(() => {
    window.clearTimeout(hoverTimerRef.current);
  }, []);

  useEffect(() => clearHoverTimer, [clearHoverTimer]);

  const closeComposer = useCallback(() => {
    clearHoverTimer();
    setComposerSession(null);
  }, [clearHoverTimer]);

  const handleAddEvent = useCallback(
    (slot?: { dayIndex: number; startMinute: number }) => {
      if (!schedulingEnabled || !canEdit) return;

      // Start at the double-clicked slot. From the + button, default to today
      // at the next full hour while the event is running, otherwise the first
      // day at 9 AM.
      const now = new Date();
      const todayIndex = scheduleDays.findIndex(
        (day) => toDateKey(day) === toDateKey(now),
      );
      const startMinute =
        slot?.startMinute ??
        (todayIndex >= 0
          ? Math.min((now.getHours() + 1) * 60, 23 * 60)
          : 9 * 60);

      sessionCounterRef.current += 1;
      setComposerSession({
        sessionID: sessionCounterRef.current,
        mode: "create",
        itemID: null,
        dayIndex: slot?.dayIndex ?? Math.max(todayIndex, 0),
        startMinute,
        endMinute: startMinute + 60,
        initialValues: EMPTY_COMPOSER_VALUES,
        readOnly: false,
        pinned: true,
      });
    },
    [schedulingEnabled, canEdit, scheduleDays],
  );

  const buildEditSession = useCallback(
    (item: ScheduleItem, pinned: boolean): ScheduleComposerSession => {
      sessionCounterRef.current += 1;
      return {
        sessionID: sessionCounterRef.current,
        mode: "edit",
        itemID: item.id,
        dayIndex: item.dayIndex,
        startMinute: item.startMinute,
        endMinute: item.endMinute,
        initialValues: getInitialValuesFromScheduleItem(item),
        readOnly: !canEdit,
        pinned,
      };
    },
    [canEdit],
  );

  const handleSelectScheduleItemForEdit = useCallback(
    (item: ScheduleItem) => {
      clearHoverTimer();
      // Pinning the event already previewed keeps the same card mounted.
      setComposerSession((current) =>
        current?.mode === "edit" && current.itemID === item.id
          ? { ...current, pinned: true }
          : buildEditSession(item, true),
      );
    },
    [buildEditSession, clearHoverTimer],
  );

  const handleEventHoverStart = useCallback(
    (item: ScheduleItem) => {
      if (composerSession?.pinned) return;
      clearHoverTimer();
      if (composerSession?.itemID === item.id) return;
      const open = () => setComposerSession(buildEditSession(item, false));
      // Moving between bars swaps the preview at once.
      if (composerSession) open();
      else hoverTimerRef.current = window.setTimeout(open, HOVER_OPEN_DELAY_MS);
    },
    [buildEditSession, clearHoverTimer, composerSession],
  );

  const handleHoverEnd = useCallback(() => {
    clearHoverTimer();
    if (!composerSession || composerSession.pinned) return;
    hoverTimerRef.current = window.setTimeout(
      () => setComposerSession((current) => (current?.pinned ? current : null)),
      HOVER_CLOSE_DELAY_MS,
    );
  }, [clearHoverTimer, composerSession]);

  const pinComposer = useCallback(() => {
    clearHoverTimer();
    setComposerSession((current) =>
      current && !current.pinned ? { ...current, pinned: true } : current,
    );
  }, [clearHoverTimer]);

  const handleComposerTimingChange = useCallback(
    (timing: Partial<ScheduleComposerTiming>) => {
      setComposerSession((current) =>
        current ? { ...current, ...timing } : null,
      );
    },
    [],
  );

  const handleComposerSave = useCallback(
    async (values: ScheduleComposerValues) => {
      if (!composerSession || composerSession.readOnly || !schedulingEnabled)
        return;

      const didSave = await saveScheduleItem(composerSession, values);
      if (!didSave) return;

      closeComposer();
    },
    [closeComposer, composerSession, saveScheduleItem, schedulingEnabled],
  );

  const handleComposerDelete = useCallback(async () => {
    if (
      !composerSession ||
      composerSession.readOnly ||
      composerSession.mode !== "edit"
    )
      return;

    const didDelete = await deleteScheduleItemByID(composerSession.itemID);
    if (!didDelete) return;

    closeComposer();
  }, [closeComposer, composerSession, deleteScheduleItemByID]);

  const handleScheduleCleared = useCallback(() => {
    setScheduleItems([]);
    closeComposer();
  }, [closeComposer, setScheduleItems]);

  const gridScrollRef = useRef<HTMLDivElement>(null);
  const theme = useTheme();
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [peek, setPeek] = useState(false);
  const [selectedDayIndex, setSelectedDayIndex] = useState<number | null>(null);
  const peekTimer = useRef<number | undefined>(undefined);
  const { open: navOpen, setOpen: setNavOpen } = useSidebar();
  // Reopens the portal sidebar that pinning the calendar closed.
  const restoreNav = useRef<(() => void) | null>(null);

  useEffect(
    () => () => {
      window.clearTimeout(peekTimer.current);
      restoreNav.current?.();
    },
    [],
  );

  // Hover the toggle to peek at the calendar in a card; click it to pin it.
  const showPeek = () => {
    window.clearTimeout(peekTimer.current);
    if (!calendarOpen) setPeek(true);
  };
  const hidePeek = () => {
    peekTimer.current = window.setTimeout(() => setPeek(false), 150);
  };

  // The portal sidebar's tone class (layouts/PortalSidebar.tsx) gives the
  // calendar its background and text colours.
  const sidebarTone =
    theme === "dark" ? "hacker-zero-sidebar" : "admin-sidebar";

  // Pinning the calendar makes room by closing the portal sidebar; unpinning,
  // or leaving the page, opens it again if it was open before.
  const toggleCalendar = () => {
    if (calendarOpen) {
      restoreNav.current?.();
      restoreNav.current = null;
    } else if (navOpen) {
      setNavOpen(false);
      restoreNav.current = () => setNavOpen(true);
    }
    setCalendarOpen(!calendarOpen);
    setPeek(false);
  };

  // Scrolls the timeline so the day's row sits just under the sticky hours.
  const jumpToDay = (dayIndex: number) => {
    setSelectedDayIndex(dayIndex);
    setPeek(false);
    const container = gridScrollRef.current;
    const row = container?.querySelector(`[data-day-index="${dayIndex}"]`);
    if (!container || !row) return;
    const hours = container.querySelector("[data-hour-header]");
    container.scrollTo({
      top:
        container.scrollTop +
        row.getBoundingClientRect().top -
        container.getBoundingClientRect().top -
        (hours?.getBoundingClientRect().height ?? 0),
      behavior: "smooth",
    });
  };

  // Only super admins can change the hackathon dates.
  const isSuperAdmin = useUserStore((s) => s.user?.role === "super_admin");

  const handleDatesSaved = () => {
    closeComposer();
    setSelectedDayIndex(null);
    reload();
  };

  const sidebarProps = {
    scheduleDays,
    selectedDayIndex,
    onSelectDay: jumpToDay,
    scheduleTags,
    onAddEvent:
      schedulingEnabled && canEdit
        ? () => {
            setPeek(false);
            handleAddEvent();
          }
        : undefined,
  };

  return (
    // Full bleed like the Emails page: sections split by borders.
    <div className="-m-4 flex h-[calc(100%+2rem)] min-h-0">
      {calendarOpen && (
        <aside
          className={cn(
            sidebarTone,
            "w-64 shrink-0 overflow-auto border-r bg-sidebar",
          )}
        >
          <ScheduleSidebar
            {...sidebarProps}
            tagActions={
              canEdit
                ? {
                    onCreate: createTag,
                    onUpdate: updateTag,
                    onDelete: deleteTag,
                    countEvents: countTagEvents,
                  }
                : undefined
            }
            footer={
              isSuperAdmin ? (
                <HackathonDatesForm
                  // Resets the fields once saved dates load back in.
                  key={`${configuredStartDate}:${configuredEndDate}`}
                  startDate={configuredStartDate}
                  endDate={configuredEndDate}
                  onSaved={handleDatesSaved}
                />
              ) : (
                <HackathonDatesSummary
                  startDate={configuredStartDate}
                  endDate={configuredEndDate}
                />
              )
            }
          />
        </aside>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <ScheduleHeader
          loading={loading}
          schedulingEnabled={schedulingEnabled}
          configuredStartDate={configuredStartDate}
          configuredEndDate={configuredEndDate}
          onScheduleCleared={handleScheduleCleared}
          leading={
            // Super admins get it before dates are set, to set them.
            scheduleDays.length > 0 || isSuperAdmin ? (
              <Popover open={peek} onOpenChange={setPeek}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <PopoverAnchor asChild>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={
                          calendarOpen ? "Close calendar" : "Open calendar"
                        }
                        aria-expanded={calendarOpen}
                        onMouseEnter={showPeek}
                        onMouseLeave={hidePeek}
                        onClick={toggleCalendar}
                      >
                        <IconCalendar className="size-4" />
                      </Button>
                    </PopoverAnchor>
                  </TooltipTrigger>
                  {/* To the right so the hover card below doesn't cover it. */}
                  <TooltipContent side="right">
                    {calendarOpen ? "Close calendar" : "Open calendar"}
                  </TooltipContent>
                </Tooltip>
                <PopoverContent
                  align="start"
                  className={cn(sidebarTone, "w-64 bg-sidebar p-0")}
                  onOpenAutoFocus={(e) => e.preventDefault()}
                  onMouseEnter={showPeek}
                  onMouseLeave={hidePeek}
                >
                  <ScheduleSidebar {...sidebarProps} />
                </PopoverContent>
              </Popover>
            ) : null
          }
        />

        {schedulingEnabled && !loading && !canEdit ? (
          <div className="m-4 shrink-0 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            A super admin has disabled schedule editing for admins. You can view
            the schedule but can&apos;t add, edit, or delete events.
          </div>
        ) : null}

        {schedulingEnabled ? (
          <ScheduleGrid
            scheduleDays={scheduleDays}
            composerSession={composerSession}
            scheduleItems={scheduleItems}
            scheduleTags={scheduleTags}
            onSelectExistingEvent={handleSelectScheduleItemForEdit}
            onEventHoverStart={handleEventHoverStart}
            onEventHoverEnd={handleHoverEnd}
            onAddEvent={canEdit ? handleAddEvent : undefined}
            onCloseComposer={closeComposer}
            scrollRef={gridScrollRef}
            composer={
              composerSession ? (
                <ScheduleComposerPanel
                  key={composerSession.sessionID}
                  session={composerSession}
                  scheduleDays={scheduleDays}
                  scheduleTags={scheduleTags}
                  onCreateTag={createTag}
                  onUpdateTag={updateTag}
                  onDeleteTag={deleteTag}
                  countOtherTagEvents={countOtherTagEvents}
                  creatingItem={creatingItem}
                  deletingItem={deletingItem}
                  onTimingChange={handleComposerTimingChange}
                  onClose={closeComposer}
                  onPin={pinComposer}
                  onHoverEnter={clearHoverTimer}
                  onHoverLeave={handleHoverEnd}
                  onSave={handleComposerSave}
                  onDelete={handleComposerDelete}
                />
              ) : null
            }
          />
        ) : null}
      </div>
    </div>
  );
}
