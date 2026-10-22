import { type RefObject, useEffect, useRef, useState } from "react";

import { useSidebar } from "@/components/ui/sidebar";
import { useTheme } from "@/shared/hooks";

/**
 * The calendar sidebar beside the timeline: hover its toggle to peek at it in
 * a card, click to pin it on the left.
 */
export function useScheduleCalendar(
  gridScrollRef: RefObject<HTMLDivElement | null>,
) {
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

  return {
    calendarOpen,
    peek,
    setPeek,
    showPeek,
    hidePeek,
    toggleCalendar,
    selectedDayIndex,
    setSelectedDayIndex,
    jumpToDay,
    sidebarTone,
  };
}

export type ScheduleCalendar = ReturnType<typeof useScheduleCalendar>;
