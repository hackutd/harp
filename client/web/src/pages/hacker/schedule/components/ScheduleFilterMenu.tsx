import { IconAdjustmentsHorizontal, IconChevronUp } from "@tabler/icons-react";
import { type CSSProperties, useState } from "react";

import { Checkbox } from "@/components/ui/checkbox";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/shared/lib/utils";

export type ScheduleFilterOption = {
  key: string;
  label: string;
  color: string;
};

type ScheduleFilterMenuProps = {
  options: ScheduleFilterOption[];
  selected: Set<string>;
  onToggle: (key: string) => void;
  /** Placement for the grey disc, which differs between phone and desktop. */
  className?: string;
  style?: CSSProperties;
};

/** The grey filter disc and its checkbox list of tags. */
export function ScheduleFilterMenu({
  options,
  selected,
  onToggle,
  className,
  style,
}: ScheduleFilterMenuProps) {
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Filter events"
          className={cn(
            "flex size-10 items-center justify-center rounded-full bg-surface text-ink transition-[translate,background-color] duration-300 ease-out outline-none hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ink/40 motion-reduce:transition-none theme-light:border theme-light:border-ink/10",
            open && "bg-surface-2",
            className,
          )}
          style={style}
        >
          {open ? (
            <IconChevronUp className="size-4.5" strokeWidth={1.75} />
          ) : (
            <IconAdjustmentsHorizontal
              className="size-4.5"
              strokeWidth={1.75}
            />
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-56 rounded-2xl border border-ink/15 !bg-surface-2 p-1.5 text-ink"
      >
        {options.map(({ key, label, color }) => (
          <label
            key={key}
            className="flex cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-ink/5"
          >
            <span className="flex items-center gap-3">
              <span
                className="size-4 rounded"
                style={{ backgroundColor: color }}
              />
              <span className="text-sm font-light">{label}</span>
            </span>
            <Checkbox
              checked={selected.has(key)}
              onCheckedChange={() => onToggle(key)}
              aria-label={`Filter by ${label}`}
              className="border-ink/25 data-[state=checked]:border-tide data-[state=checked]:bg-tide data-[state=checked]:text-white"
            />
          </label>
        ))}
      </PopoverContent>
    </Popover>
  );
}
