import { IconEdit } from "@tabler/icons-react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { ScheduleTag } from "@/types";

import { ScheduleDayCalendar } from "./ScheduleDayCalendar";
import {
  type ScheduleTagActions,
  type ScheduleTagFilter,
  ScheduleTagKey,
} from "./ScheduleTagKey";

const RANGE_FORMAT = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
});

type ScheduleSidebarProps = {
  scheduleDays: Date[];
  selectedDayIndex: number | null;
  onSelectDay: (dayIndex: number) => void;
  scheduleTags: ScheduleTag[];
  /** Lets the tags be added and edited; omitted for a read-only key. */
  tagActions?: ScheduleTagActions;
  /** Keeps the calendar on the hackathon's month(s), for hackers. */
  lockMonths?: boolean;
  /** Makes the tags toggle a filter, for the hacker schedule. */
  tagFilter?: ScheduleTagFilter;
  /** Omitted when the admin can't edit the schedule. */
  onAddEvent?: () => void;
  /** Shown under the calendar, e.g. the super admin date form. */
  footer?: ReactNode;
};

/** The calendar sidebar, shown pinned on the left or as the hover card. */
export function ScheduleSidebar({
  scheduleDays,
  selectedDayIndex,
  onSelectDay,
  scheduleTags,
  tagActions,
  tagFilter,
  lockMonths,
  onAddEvent,
  footer,
}: ScheduleSidebarProps) {
  const first = scheduleDays[0];
  const last = scheduleDays[scheduleDays.length - 1];

  return (
    <div className="flex flex-col">
      {/* Same height as the page header (py-3 around a 32px row) so the
          bottom lines meet. */}
      <div className="box-content flex h-8 items-center justify-between gap-2 border-b px-3 py-3">
        <p className="text-sm font-medium">
          {first && last ? RANGE_FORMAT.formatRange(first, last) : "No dates"}
        </p>
        {onAddEvent ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={onAddEvent}
                aria-label="Create event"
              >
                <IconEdit className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Create event</TooltipContent>
          </Tooltip>
        ) : null}
      </div>
      <ScheduleDayCalendar
        scheduleDays={scheduleDays}
        selectedDayIndex={selectedDayIndex}
        onSelectDay={onSelectDay}
        lockMonths={lockMonths}
      />
      <ScheduleTagKey
        scheduleTags={scheduleTags}
        actions={tagActions}
        filter={tagFilter}
      />
      {footer ? <div className="border-t p-3">{footer}</div> : null}
    </div>
  );
}
