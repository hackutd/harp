import { Calendar } from "@/components/ui/calendar";
import { toDateKey } from "@/shared/lib/datetime";

type ScheduleDayCalendarProps = {
  scheduleDays: Date[];
  selectedDayIndex: number | null;
  onSelectDay: (dayIndex: number) => void;
};

/** Month view where only the hackathon days can be picked. */
export function ScheduleDayCalendar({
  scheduleDays,
  selectedDayIndex,
  onSelectDay,
}: ScheduleDayCalendarProps) {
  const dayKeys = scheduleDays.map(toDateKey);

  return (
    <Calendar
      mode="single"
      // Clicking the selected day again still jumps to it instead of clearing.
      required
      className="bg-transparent"
      defaultMonth={scheduleDays[0]}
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
