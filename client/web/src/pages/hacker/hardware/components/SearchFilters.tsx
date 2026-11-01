import {
  IconAdjustmentsHorizontal,
  IconSearch,
  type TablerIcon,
} from "@tabler/icons-react";
import { createElement, useState } from "react";

import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/shared/lib/utils";

import { chipClass } from "../styles";

export interface FilterGroup {
  label: string;
  options: { value: string; label: string; icon?: TablerIcon }[];
  picked: string[];
  onChange: (picked: string[]) => void;
}

interface SearchFiltersProps {
  query: string;
  onQueryChange: (query: string) => void;
  placeholder: string;
  /** Chip groups in the Filters popover; a group with one option is left out. */
  groups: FilterGroup[];
  /** Frosted glass like the directory's filters, rather than solid. */
  frosted?: boolean;
}

/** A search box with a Filters button that opens chip groups under it. */
export function SearchFilters({
  query,
  onQueryChange,
  placeholder,
  groups,
  frosted = false,
}: SearchFiltersProps) {
  const [open, setOpen] = useState(false);
  const shown = groups.filter((g) => g.options.length > 1);
  const pickedCount = groups.reduce((n, g) => n + g.picked.length, 0);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor className="flex gap-2">
        <div className="relative flex-1">
          <IconSearch
            className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-ink/55"
            strokeWidth={1.5}
          />
          <Input
            type="search"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder={placeholder}
            aria-label={placeholder}
            className="h-11 rounded-full pl-10 shadow-none focus-visible:border-ink/40 focus-visible:ring-0"
          />
        </div>
        {shown.length > 0 && (
          <PopoverTrigger asChild>
            <button
              type="button"
              className={cn(chipClass(open || pickedCount > 0), "h-11")}
            >
              <IconAdjustmentsHorizontal className="size-4" strokeWidth={1.5} />
              <span className="hidden sm:inline">Filters</span>
              {pickedCount > 0 && <span>{pickedCount}</span>}
            </button>
          </PopoverTrigger>
        )}
      </PopoverAnchor>
      {/* Floats over the cards under the Filters button: solid by default
          so they don't show through, or frosted glass. */}
      <PopoverContent
        align="end"
        side="bottom"
        sideOffset={12}
        avoidCollisions={false}
        className={cn(
          "max-h-(--radix-popover-content-available-height) w-[26rem] max-w-(--radix-popover-trigger-width) space-y-4 overflow-y-auto rounded-xl border-ink/10 p-4 text-ink shadow-xl",
          frosted ? "bg-surface/60! backdrop-blur-xl" : "bg-surface",
        )}
      >
        {shown.map((group) => (
          <div key={group.label}>
            <p className="text-xs text-ink">{group.label}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {group.options.map((option) => {
                const selected = group.picked.includes(option.value);
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() =>
                      group.onChange(
                        selected
                          ? group.picked.filter((v) => v !== option.value)
                          : [...group.picked, option.value],
                      )
                    }
                    className={chipClass(selected)}
                  >
                    {option.icon &&
                      createElement(option.icon, {
                        className: "size-4",
                        strokeWidth: 1.5,
                      })}
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
        {pickedCount > 0 && (
          <button
            type="button"
            onClick={() => groups.forEach((g) => g.onChange([]))}
            className="text-sm font-light text-ink/65 hover:text-ink"
          >
            Clear filters
          </button>
        )}
      </PopoverContent>
    </Popover>
  );
}
