import { IconCalendar } from "@tabler/icons-react";
import type { ComponentProps } from "react";

import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/shared/lib/utils";

import type { ScheduleCalendar } from "../hooks/useScheduleCalendar";
import { ScheduleSidebar } from "./ScheduleSidebar";

type ScheduleCalendarToggleProps = {
  calendar: ScheduleCalendar;
  /** The hover card's sidebar: the pinned one's props minus its editing. */
  sidebarProps: ComponentProps<typeof ScheduleSidebar>;
};

/** The header button that peeks at the calendar on hover and pins it on click. */
export function ScheduleCalendarToggle({
  calendar,
  sidebarProps,
}: ScheduleCalendarToggleProps) {
  const {
    calendarOpen,
    peek,
    setPeek,
    showPeek,
    hidePeek,
    toggleCalendar,
    sidebarTone,
  } = calendar;
  const label = calendarOpen ? "Close calendar" : "Open calendar";

  return (
    <Popover open={peek} onOpenChange={setPeek}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverAnchor asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={label}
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
        <TooltipContent side="right">{label}</TooltipContent>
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
  );
}
