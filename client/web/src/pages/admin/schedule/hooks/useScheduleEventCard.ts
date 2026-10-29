import { useCallback, useEffect, useRef, useState } from "react";

import type {
  ScheduleComposerSession,
  ScheduleComposerValues,
  ScheduleItem,
} from "../types";

// Hover waits a beat before opening and gives the pointer time to cross from
// the bar onto the card before closing.
const HOVER_OPEN_DELAY_MS = 300;
const HOVER_CLOSE_DELAY_MS = 150;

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

/** The event card's session for an existing event. */
export function editSessionFor(
  item: ScheduleItem,
  sessionID: number,
  readOnly: boolean,
  pinned: boolean,
): ScheduleComposerSession {
  return {
    sessionID,
    mode: "edit",
    itemID: item.id,
    dayIndex: item.dayIndex,
    startMinute: item.startMinute,
    endMinute: item.endMinute,
    initialValues: getInitialValuesFromScheduleItem(item),
    readOnly,
    pinned,
  };
}

/**
 * The event card beside a timeline bar: hovering a bar previews it, clicking
 * the bar or into the card pins it open.
 */
export function useScheduleEventCard(readOnly: boolean) {
  const [composerSession, setComposerSession] =
    useState<ScheduleComposerSession | null>(null);

  const sessionCounterRef = useRef(0);
  const hoverTimerRef = useRef<number | undefined>(undefined);

  const nextSessionID = useCallback(() => {
    sessionCounterRef.current += 1;
    return sessionCounterRef.current;
  }, []);

  const clearHoverTimer = useCallback(() => {
    window.clearTimeout(hoverTimerRef.current);
  }, []);

  useEffect(() => clearHoverTimer, [clearHoverTimer]);

  const closeComposer = useCallback(() => {
    clearHoverTimer();
    setComposerSession(null);
  }, [clearHoverTimer]);

  const buildEditSession = useCallback(
    (item: ScheduleItem, pinned: boolean) =>
      editSessionFor(item, nextSessionID(), readOnly, pinned),
    [nextSessionID, readOnly],
  );

  const selectEvent = useCallback(
    (item: ScheduleItem) => {
      clearHoverTimer();
      // Pinning the event already previewed keeps the same card mounted, and
      // clicking the selected event again closes its card.
      setComposerSession((current) => {
        if (current?.mode !== "edit" || current.itemID !== item.id)
          return buildEditSession(item, true);
        return current.pinned ? null : { ...current, pinned: true };
      });
    },
    [buildEditSession, clearHoverTimer],
  );

  const hoverStart = useCallback(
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

  const hoverEnd = useCallback(() => {
    clearHoverTimer();
    if (!composerSession || composerSession.pinned) return;
    hoverTimerRef.current = window.setTimeout(
      () => setComposerSession((current) => (current?.pinned ? current : null)),
      HOVER_CLOSE_DELAY_MS,
    );
  }, [clearHoverTimer, composerSession]);

  const pin = useCallback(() => {
    clearHoverTimer();
    setComposerSession((current) =>
      current && !current.pinned ? { ...current, pinned: true } : current,
    );
  }, [clearHoverTimer]);

  return {
    composerSession,
    setComposerSession,
    nextSessionID,
    clearHoverTimer,
    closeComposer,
    selectEvent,
    hoverStart,
    hoverEnd,
    pin,
  };
}
