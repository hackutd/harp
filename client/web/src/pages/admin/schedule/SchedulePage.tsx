import { useCallback, useRef } from "react";

import { toDateKey } from "@/shared/lib/datetime";
import { cn } from "@/shared/lib/utils";
import { useUserStore } from "@/shared/stores";

import { ScheduleComposerPanel } from "./components/composer/ScheduleComposerPanel";
import {
  HackathonDatesForm,
  HackathonDatesSummary,
} from "./components/HackathonDatesForm";
import { ScheduleCalendarToggle } from "./components/ScheduleCalendarToggle";
import { ScheduleGrid } from "./components/ScheduleGrid";
import { ScheduleHeader } from "./components/ScheduleHeader";
import { ScheduleSidebar } from "./components/ScheduleSidebar";
import { useScheduleCalendar } from "./hooks/useScheduleCalendar";
import { useScheduleCrud } from "./hooks/useScheduleCrud";
import { useScheduleData } from "./hooks/useScheduleData";
import { useScheduleEventCard } from "./hooks/useScheduleEventCard";
import { useScheduleTags } from "./hooks/useScheduleTags";
import type { ScheduleComposerTiming, ScheduleComposerValues } from "./types";

const EMPTY_COMPOSER_VALUES: ScheduleComposerValues = {
  title: "",
  location: "",
  details: "",
  tag: "",
};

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

  const {
    composerSession,
    setComposerSession,
    nextSessionID,
    clearHoverTimer,
    closeComposer,
    selectEvent,
    hoverStart,
    hoverEnd,
    pin,
  } = useScheduleEventCard(!canEdit);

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

      setComposerSession({
        sessionID: nextSessionID(),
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
    [
      schedulingEnabled,
      canEdit,
      scheduleDays,
      setComposerSession,
      nextSessionID,
    ],
  );

  const handleComposerTimingChange = useCallback(
    (timing: Partial<ScheduleComposerTiming>) => {
      setComposerSession((current) =>
        current ? { ...current, ...timing } : null,
      );
    },
    [setComposerSession],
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
  const calendar = useScheduleCalendar(gridScrollRef);
  const { calendarOpen, setPeek, selectedDayIndex, setSelectedDayIndex } =
    calendar;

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
    onSelectDay: calendar.jumpToDay,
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
            calendar.sidebarTone,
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
              <ScheduleCalendarToggle
                calendar={calendar}
                sidebarProps={sidebarProps}
              />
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
            onSelectExistingEvent={selectEvent}
            onEventHoverStart={hoverStart}
            onEventHoverEnd={hoverEnd}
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
                  onPin={pin}
                  onHoverEnter={clearHoverTimer}
                  onHoverLeave={hoverEnd}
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
