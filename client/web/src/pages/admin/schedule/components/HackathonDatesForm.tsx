import { IconAlertTriangle, IconCalendarMonth } from "@tabler/icons-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  resetHackathon,
  updateHackathonDateRange,
} from "@/pages/superadmin/settings/api";
import { errorAlert } from "@/shared/lib/api";
import {
  formatPickerDate,
  parseDateOnly,
  toDateKey,
} from "@/shared/lib/datetime";
import { cn } from "@/shared/lib/utils";

import { MS_PER_DAY } from "../constants";

// The backend refuses a longer range.
const MAX_DAYS = 7;

type DateFieldProps = {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  isDisabledDate?: (date: Date) => boolean;
  /** The hackathon's days, shaded so the picked range reads as one block. */
  range?: { from: Date; to: Date };
};

// The same button-and-calendar picker as the hackathon settings dialog.
function DateField({
  id,
  label,
  value,
  onChange,
  isDisabledDate,
  range,
}: DateFieldProps) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const parsed = parseDateOnly(value);

  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-xs">
        {label}
      </Label>
      <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
        <PopoverTrigger asChild>
          <Button
            id={id}
            variant="outline"
            className={cn(
              "w-full justify-between font-normal",
              !parsed && "text-muted-foreground",
            )}
          >
            {formatPickerDate(parsed)}
            <IconCalendarMonth className="text-muted-foreground size-4" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-auto p-0">
          <Calendar
            mode="single"
            selected={parsed ?? undefined}
            defaultMonth={parsed ?? undefined}
            disabled={isDisabledDate}
            modifiers={
              range
                ? {
                    range_start: range.from,
                    range_end: range.to,
                    range_middle: { after: range.from, before: range.to },
                  }
                : undefined
            }
            onSelect={(selected) => {
              if (!selected) return;
              onChange(toDateKey(selected));
              setPickerOpen(false);
            }}
          />
        </PopoverContent>
      </Popover>
    </div>
  );
}

/** What admins see in place of the form: the same dates, read-only. */
export function HackathonDatesSummary({
  startDate,
  endDate,
}: {
  startDate: string | null;
  endDate: string | null;
}) {
  const rows = [
    ["Start", startDate],
    ["End", endDate],
  ] as const;

  return (
    <div className="space-y-3">
      <p className="text-sm font-medium">Hackathon dates</p>
      <dl className="space-y-2">
        {rows.map(([label, value]) => (
          <div key={label} className="space-y-0.5">
            <dt className="text-sidebar-foreground/70 text-xs">{label}</dt>
            <dd className="text-sm">
              {value ? formatPickerDate(parseDateOnly(value)) : "Not set"}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

type HackathonDatesFormProps = {
  startDate: string | null;
  endDate: string | null;
  onSaved: () => void;
};

/** Super admin only: the hackathon start and end dates the schedule spans. */
export function HackathonDatesForm({
  startDate,
  endDate,
  onSaved,
}: HackathonDatesFormProps) {
  const [start, setStart] = useState(startDate ?? "");
  const [end, setEnd] = useState(endDate ?? "");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [clearSchedule, setClearSchedule] = useState(false);
  const [saving, setSaving] = useState(false);

  const parsedStart = parseDateOnly(start);
  const parsedEnd = parseDateOnly(end);
  // Rounded so a daylight saving change inside the range doesn't skew it.
  const days =
    parsedStart && parsedEnd
      ? Math.round((parsedEnd.getTime() - parsedStart.getTime()) / MS_PER_DAY) +
        1
      : 0;
  const error =
    !parsedStart || !parsedEnd
      ? "Pick a start and end date."
      : days < 1
        ? "The end date must be on or after the start date."
        : days > MAX_DAYS
          ? `The hackathon can't run longer than ${MAX_DAYS} days.`
          : null;
  const range =
    parsedStart && parsedEnd && parsedEnd >= parsedStart
      ? { from: parsedStart, to: parsedEnd }
      : undefined;
  const changed = start !== (startDate ?? "") || end !== (endDate ?? "");
  const lastAllowedEnd = parsedStart
    ? new Date(
        parsedStart.getFullYear(),
        parsedStart.getMonth(),
        parsedStart.getDate() + MAX_DAYS - 1,
      )
    : null;

  async function save() {
    setSaving(true);
    const res = await updateHackathonDateRange(start, end);
    if (res.status !== 200) {
      setSaving(false);
      errorAlert(res);
      return;
    }

    if (clearSchedule) {
      const clearRes = await resetHackathon({ reset_schedule: true });
      if (clearRes.status !== 200) {
        toast.error(
          `Dates saved, but clearing the schedule failed: ${clearRes.error ?? "Unknown error"}`,
        );
      } else {
        toast.success("Hackathon dates saved and schedule cleared.");
      }
    } else {
      toast.success("Hackathon dates saved.");
    }

    setSaving(false);
    setConfirmOpen(false);
    onSaved();
  }

  return (
    <div className="space-y-3">
      <p className="text-sm font-medium">Hackathon dates</p>
      <DateField
        id="schedule-start-date"
        label="Start"
        value={start}
        onChange={setStart}
        range={range}
      />
      <DateField
        id="schedule-end-date"
        label="End"
        value={end}
        onChange={setEnd}
        range={range}
        // Within the 7 days from the start.
        isDisabledDate={(date) =>
          !!parsedStart &&
          !!lastAllowedEnd &&
          (date < parsedStart || date > lastAllowedEnd)
        }
      />
      {changed && error ? (
        <p className="text-destructive text-xs">{error}</p>
      ) : null}
      <Button
        size="sm"
        className="w-full"
        disabled={!changed || error !== null}
        onClick={() => {
          setClearSchedule(false);
          setConfirmOpen(true);
        }}
      >
        Save dates
      </Button>

      <Dialog
        open={confirmOpen}
        onOpenChange={(open) => !saving && setConfirmOpen(open)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <IconAlertTriangle className="size-5 text-amber-500" />
              Change hackathon dates?
            </DialogTitle>
            <DialogDescription>
              Schedule events outside the new dates stay hidden in the admin
              calendar, but they are still returned by the public schedule.
              Clear them if you no longer need them.
            </DialogDescription>
          </DialogHeader>

          <div className="flex items-start gap-3 rounded-md border p-4">
            <Checkbox
              id="schedule-clear-on-date-change"
              checked={clearSchedule}
              onCheckedChange={(checked) => setClearSchedule(checked === true)}
              disabled={saving}
            />
            <div className="grid gap-1.5 leading-none">
              <Label htmlFor="schedule-clear-on-date-change">
                Clear existing schedule events
              </Label>
              <p className="text-muted-foreground text-xs">
                Permanently deletes all current schedule events. This cannot be
                undone.
              </p>
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              disabled={saving}
              onClick={() => setConfirmOpen(false)}
            >
              Cancel
            </Button>
            <Button
              variant={clearSchedule ? "destructive" : "default"}
              disabled={saving}
              onClick={() => void save()}
            >
              {saving ? "Saving..." : "Confirm"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
