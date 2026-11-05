import {
  IconClock,
  IconMapPin,
  IconTag,
  IconTrash,
  IconX,
} from "@tabler/icons-react";
import { useCallback, useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { PopoverContent } from "@/components/ui/popover";
import { getLocalTimeZoneLabel } from "@/shared/lib/datetime";
import { paletteColor } from "@/shared/lib/schedule-colors";
import { cn } from "@/shared/lib/utils";
import type { ScheduleTag } from "@/types";

import type {
  ScheduleComposerSession,
  ScheduleComposerTiming,
  ScheduleComposerValues,
} from "../../types";
import {
  formatDayHeader,
  formatDuration,
  MINUTES_PER_DAY,
  parseTimeCandidates,
} from "../../utils";
import { ScheduleSideMenu, ScheduleSideMenuItem } from "./ScheduleSideMenu";
import { ScheduleTagMenu, Swatch } from "./ScheduleTagMenu";
import { ScheduleTimeField } from "./ScheduleTimeField";

type ScheduleComposerPanelProps = {
  session: ScheduleComposerSession;
  scheduleDays: Date[];
  scheduleTags: ScheduleTag[];
  onCreateTag: (name: string, color: string) => Promise<ScheduleTag | null>;
  onUpdateTag: (
    tag: ScheduleTag,
    patch: { name?: string; color?: string },
  ) => Promise<ScheduleTag | null>;
  onDeleteTag: (tag: ScheduleTag) => Promise<boolean>;
  countOtherTagEvents: (tagName: string) => number;
  creatingItem: boolean;
  deletingItem: boolean;
  onTimingChange: (timing: Partial<ScheduleComposerTiming>) => void;
  onClose: () => void;
  /** Turns a hover preview into an open editing card. */
  onPin: () => void;
  onHoverEnter: () => void;
  onHoverLeave: () => void;
  onSave: (values: ScheduleComposerValues) => Promise<void>;
  onDelete: () => Promise<void>;
  /** Renders in a plain box with these classes instead of the popover. */
  sheetClassName?: string;
};

const START_OPTIONS = Array.from({ length: 96 }, (_, index) => index * 15);
const MENU_TRIGGER =
  "hover:bg-muted -ml-1 flex h-6 items-center gap-2 rounded-md px-1 text-[13px] disabled:pointer-events-none";

// Inputs read as plain text so the card matches the hover details card.
const TEXT_INPUT =
  "placeholder:text-muted-foreground w-full bg-transparent text-[13px] outline-none";
const ICON = "text-muted-foreground size-3.5 shrink-0";
const ICON_BUTTON =
  "text-muted-foreground hover:bg-muted hover:text-foreground flex size-6 items-center justify-center rounded-md transition-colors";

export function ScheduleComposerPanel({
  session,
  scheduleDays,
  scheduleTags,
  onCreateTag,
  onUpdateTag,
  onDeleteTag,
  countOtherTagEvents,
  creatingItem,
  deletingItem,
  onTimingChange,
  onClose,
  onPin,
  onHoverEnter,
  onHoverLeave,
  onSave,
  onDelete,
  sheetClassName,
}: ScheduleComposerPanelProps) {
  const [values, setValues] = useState<ScheduleComposerValues>(
    session.initialValues,
  );

  const isEditing = session.mode === "edit";
  const { readOnly, pinned, startMinute, endMinute } = session;
  const timeZone = getLocalTimeZoneLabel();

  const setValue = (patch: Partial<ScheduleComposerValues>) =>
    setValues((current) => ({ ...current, ...patch }));

  // Mounted per session (keyed by its ID), so this is the event as opened.
  const [initialTiming] = useState({
    dayIndex: session.dayIndex,
    startMinute,
    endMinute,
  });
  const initialValues = session.initialValues;
  const hasEdits =
    values.title !== initialValues.title ||
    values.location !== initialValues.location ||
    values.details !== initialValues.details ||
    values.tag !== initialValues.tag ||
    session.dayIndex !== initialTiming.dayIndex ||
    startMinute !== initialTiming.startMinute ||
    endMinute !== initialTiming.endMinute;

  // Puts the event back as it was opened, keeping the card open.
  const discardEdits = () => {
    setValues(initialValues);
    onTimingChange(initialTiming);
  };

  const day = scheduleDays[session.dayIndex];
  const endsNextDay = endMinute > MINUTES_PER_DAY;

  // Moving the start keeps the event's length, like most calendars do.
  const commitStart = (minute: number) =>
    onTimingChange({
      startMinute: minute,
      endMinute: minute + endMinute - startMinute,
    });

  // An end at or before the start means the next day, e.g. 11:30 PM → 12:30 AM.
  const parseEnd = useCallback(
    (text: string) =>
      parseTimeCandidates(text).map((minute) =>
        minute > startMinute ? minute : minute + MINUTES_PER_DAY,
      ),
    [startMinute],
  );

  // Ends run in quarter hours from the start, up to a full day.
  const endOptions = useMemo(
    () =>
      Array.from({ length: 96 }, (_, index) => startMinute + (index + 1) * 15),
    [startMinute],
  );

  // One side menu open at a time; the time fields run their own on focus.
  const [openMenu, setOpenMenu] = useState<"day" | "tag" | null>(null);
  const closeMenu = useCallback(() => setOpenMenu(null), []);
  const toggleMenu = (menu: "day" | "tag") =>
    setOpenMenu((current) => (current === menu ? null : menu));

  // Deleting asks first, in the card's footer. A dialog would sit outside the
  // card, and clicking it would close the card (and the dialog with it).
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const canDelete = isEditing && pinned && !readOnly;

  // With the event selected (its card pinned), Delete or Backspace asks to
  // delete it, unless the key is editing a field.
  useEffect(() => {
    if (!canDelete) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Delete" && event.key !== "Backspace") return;
      const target = event.target as HTMLElement;
      if (target.closest("input, textarea, [contenteditable='true']")) return;
      event.preventDefault();
      setConfirmingDelete(true);
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [canDelete]);

  // A tag name left on an event after its tag was deleted elsewhere still
  // shows, in the fallback gray.
  const selectedTag = scheduleTags.find(
    (tag) => tag.name.toLowerCase() === values.tag.toLowerCase(),
  );

  const body = (
    <>
      <div>
        <span className="text-muted-foreground text-xs font-medium">
          {readOnly || !pinned
            ? "Event"
            : isEditing
              ? "Edit event"
              : "New event"}
        </span>
        {/* Pinned to the corner so the header row is only as tall as its
            label, keeping the title close under it. */}
        <div
          className={cn(
            "absolute top-1 right-1 flex items-center gap-0.5",
            !pinned && "hidden",
          )}
        >
          {isEditing && !readOnly ? (
            <button
              type="button"
              onClick={() => setConfirmingDelete(true)}
              disabled={creatingItem || deletingItem}
              aria-label="Delete event"
              className={cn(ICON_BUTTON, "hover:text-destructive")}
            >
              <IconTrash
                className={cn("size-3.5", deletingItem && "animate-pulse")}
              />
            </button>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className={ICON_BUTTON}
          >
            <IconX className="size-3.5" />
          </button>
        </div>
      </div>

      <fieldset disabled={readOnly} className="contents">
        <input
          aria-label="Title"
          autoFocus={!isEditing}
          className={cn(TEXT_INPUT, "mt-0.5 text-sm leading-snug font-medium")}
          value={values.title}
          onChange={(event) => setValue({ title: event.target.value })}
          placeholder="Add title"
        />

        <div className="mt-2.5 -mx-3.5 border-t px-3.5 pt-2.5">
          <div className="relative flex items-center gap-2.5">
            <IconClock className={ICON} />
            <div className="-ml-1 flex min-w-0 flex-1 items-center">
              <ScheduleTimeField
                label="Start time"
                value={startMinute}
                listOptions={START_OPTIONS}
                parse={parseTimeCandidates}
                onCommit={commitStart}
              />
              <span className="text-muted-foreground mx-0.5 shrink-0 text-[13px]">
                →
              </span>
              <ScheduleTimeField
                label="End time"
                value={endMinute}
                listOptions={endOptions}
                parse={parseEnd}
                describe={(minute) => formatDuration(minute - startMinute)}
                onCommit={(minute) => onTimingChange({ endMinute: minute })}
              />
              {/* One line: a length that doesn't fit trails off with an ellipsis.
                  Right-aligned so it lines up with the timezone below. */}
              <span className="text-muted-foreground ml-auto min-w-0 truncate pl-1 text-[13px]">
                {formatDuration(endMinute - startMinute)}
              </span>
            </div>
          </div>
          <div className="relative mt-1 flex items-center gap-1 pl-6">
            <button
              type="button"
              aria-label="Day"
              aria-expanded={openMenu === "day"}
              data-side-menu-trigger
              data-escape-local={openMenu === "day" || undefined}
              className={MENU_TRIGGER}
              onClick={() => toggleMenu("day")}
            >
              {day ? formatDayHeader(day) : "Day"}
            </button>
            {openMenu === "day" ? (
              <ScheduleSideMenu
                label="Day"
                activeKey={session.dayIndex}
                onClose={closeMenu}
              >
                {scheduleDays.map((scheduleDay, index) => (
                  <ScheduleSideMenuItem
                    key={scheduleDay.toISOString()}
                    active={index === session.dayIndex}
                    onSelect={() => {
                      onTimingChange({ dayIndex: index });
                      setOpenMenu(null);
                    }}
                  >
                    {formatDayHeader(scheduleDay)}
                  </ScheduleSideMenuItem>
                ))}
              </ScheduleSideMenu>
            ) : null}
            {endsNextDay && day ? (
              <span className="text-[13px] whitespace-nowrap">
                <span className="text-muted-foreground mr-1">→</span>
                {formatDayHeader(
                  new Date(
                    day.getFullYear(),
                    day.getMonth(),
                    day.getDate() + 1,
                  ),
                )}
              </span>
            ) : null}
            <span
              className="text-muted-foreground ml-auto truncate text-xs"
              title={timeZone.label}
            >
              {timeZone.abbrev || timeZone.iana}
            </span>
          </div>
        </div>

        <div className="mt-2.5 space-y-2 -mx-3.5 border-t px-3.5 pt-2.5">
          <div className="flex items-center gap-2.5">
            <IconMapPin className={ICON} />
            <input
              aria-label="Location"
              className={TEXT_INPUT}
              value={values.location}
              onChange={(event) => setValue({ location: event.target.value })}
              placeholder="Location"
            />
          </div>
          <div className="relative flex items-center gap-2.5">
            <IconTag className={ICON} />
            <button
              type="button"
              aria-label="Tag"
              aria-expanded={openMenu === "tag"}
              data-side-menu-trigger
              data-escape-local={openMenu === "tag" || undefined}
              className={MENU_TRIGGER}
              onClick={() => toggleMenu("tag")}
            >
              {values.tag ? (
                <>
                  <Swatch color={paletteColor(selectedTag?.color).color} />
                  {values.tag}
                </>
              ) : (
                <span className="text-muted-foreground">No tag</span>
              )}
            </button>
            {openMenu === "tag" ? (
              <ScheduleTagMenu
                scheduleTags={scheduleTags}
                selectedName={values.tag}
                onSelect={(tag) => setValue({ tag })}
                onCreate={onCreateTag}
                onUpdate={onUpdateTag}
                onDelete={onDeleteTag}
                countOtherEvents={countOtherTagEvents}
                onClose={closeMenu}
              />
            ) : null}
          </div>
        </div>

        <div className="mt-2.5 -mx-3.5 border-t px-3.5 pt-2.5">
          <textarea
            aria-label="Description"
            className={cn(
              TEXT_INPUT,
              "field-sizing-content min-h-5 resize-none leading-relaxed",
            )}
            value={values.details}
            onChange={(event) => setValue({ details: event.target.value })}
            placeholder="Description"
          />
        </div>
      </fieldset>

      {readOnly ||
      !pinned ||
      (isEditing &&
        !hasEdits &&
        !confirmingDelete) ? null : confirmingDelete ? (
        <div className="mt-2.5 -mx-3.5 border-t px-3.5 pt-2.5">
          <p className="text-sm font-medium">Delete this event?</p>
          <p className="text-muted-foreground text-xs">
            This can&apos;t be undone.
          </p>
          <div className="mt-2 flex justify-end gap-1.5">
            <Button
              variant="ghost"
              size="sm"
              className="h-7"
              onClick={() => setConfirmingDelete(false)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              className="h-7"
              // Focused so Enter confirms after pressing Delete.
              autoFocus
              disabled={deletingItem}
              onClick={onDelete}
            >
              {deletingItem ? "Deleting..." : "Delete"}
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-2.5 -mx-3.5 border-t px-3.5 pt-2.5">
          {/* An existing event asks before saving, like the tag menu, and
              only once something changed. */}
          {isEditing && hasEdits ? (
            <p className="text-muted-foreground mb-2 text-xs">Are you sure?</p>
          ) : null}
          <div className="flex items-center justify-end gap-1.5">
            {isEditing ? (
              hasEdits ? (
                <>
                  <button
                    type="button"
                    className="text-muted-foreground hover:bg-accent hover:text-foreground rounded-md px-2 py-1 text-xs transition-colors"
                    onClick={discardEdits}
                  >
                    Cancel
                  </button>
                  {/* The tag menu's small button size, in the primary blue. */}
                  <button
                    type="button"
                    className="bg-primary text-primary-foreground hover:bg-primary/90 rounded-md px-2 py-1 text-xs font-medium transition-colors disabled:opacity-50"
                    onClick={() => onSave(values)}
                    disabled={
                      !values.title.trim() || creatingItem || deletingItem
                    }
                  >
                    {creatingItem ? "Saving..." : "Save changes"}
                  </button>
                </>
              ) : null
            ) : (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7"
                  onClick={onClose}
                >
                  Cancel
                </Button>
                <Button
                  size="sm"
                  className="h-7"
                  onClick={() => onSave(values)}
                  disabled={
                    !values.title.trim() || creatingItem || deletingItem
                  }
                >
                  {creatingItem ? "Creating..." : "Create"}
                </Button>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );

  // The hacker phone schedule shows the card as a bottom sheet.
  if (sheetClassName) {
    return (
      <div
        aria-label="Event details"
        className={cn("relative rounded-lg px-3.5 pt-2 pb-3.5", sheetClassName)}
      >
        {body}
      </div>
    );
  }

  // Rendered inside the grid's Popover, which anchors it to the event's bar.
  return (
    <PopoverContent
      side="bottom"
      align="start"
      sideOffset={2}
      collisionPadding={12}
      aria-label={
        readOnly ? "Event details" : isEditing ? "Edit event" : "New event"
      }
      // Not clipped: the dark side menus hang off the card's edge.
      className="relative w-64 rounded-lg px-3.5 pt-2 pb-3.5 shadow-lg"
      // Focus stays on the clicked event; a new event focuses its title.
      onOpenAutoFocus={(event) => event.preventDefault()}
      // The hover preview is this same card: clicking into any section edits
      // it in place, and pins the card so leaving it no longer closes it.
      onPointerDownCapture={onPin}
      onFocusCapture={onPin}
      onPointerEnter={onHoverEnter}
      onPointerLeave={onHoverLeave}
      // The card's own bar isn't outside it: the bar's click pins or closes
      // the card, which dismissing on pointer down would turn into a reopen.
      onInteractOutside={(event) => {
        if (
          isEditing &&
          (event.target as Element).closest(
            `[data-event-id="${session.itemID}"]`,
          )
        )
          event.preventDefault();
      }}
      onEscapeKeyDown={(event) => {
        // Escape while confirming a delete only backs out of it.
        if (confirmingDelete) {
          event.preventDefault();
          setConfirmingDelete(false);
          return;
        }
        // Escape in a time field or open side menu only closes that.
        if ((event.target as HTMLElement).closest("[data-escape-local]")) {
          event.preventDefault();
          setOpenMenu(null);
        }
      }}
    >
      {body}
    </PopoverContent>
  );
}
