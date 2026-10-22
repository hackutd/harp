import { Calendar } from "@/components/ui/calendar";
import { toDateKey } from "@/shared/lib/datetime";

type ScheduleDayCalendarProps = {
  scheduleDays: Date[];
  selectedDayIndex: number | null;
  onSelectDay: (dayIndex: number) => void;
  /** Keeps the view on the hackathon's own month(s), for hackers. */
  lockMonths?: boolean;
};

/** Month view where only the hackathon days can be picked. */
export function ScheduleDayCalendar({
  scheduleDays,
  selectedDayIndex,
  onSelectDay,
  lockMonths = false,
}: ScheduleDayCalendarProps) {
  const dayKeys = scheduleDays.map(toDateKey);
  const first = scheduleDays[0];
  const last = scheduleDays[scheduleDays.length - 1];
  // A hackathon spanning a month end keeps its arrows, bounded to both months.
  const oneMonth =
    first?.getMonth() === last?.getMonth() &&
    first?.getFullYear() === last?.getFullYear();

  return (
    <Calendar
      mode="single"
      // Clicking the selected day again still jumps to it instead of clearing.
      required
      className="bg-transparent"
      defaultMonth={first}
      {...(lockMonths && {
        startMonth: first,
        endMonth: last,
        hideNavigation: oneMonth,
      })}
      selected={
        selectedDayIndex === null ? undefined : scheduleDays[selectedDayIndex]
      }
      onSelect={(date) => {
        const dayIndex = dayKeys.indexOf(toDateKey(date));
        if (dayIndex >= 0) onSelectDay(dayIndex);
      }}
      disabled={(date) => !dayKeys.includes(toDateKey(date))}
    />
  );
}
