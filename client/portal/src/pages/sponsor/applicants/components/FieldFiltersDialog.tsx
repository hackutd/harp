import { IconAdjustmentsHorizontal } from "@tabler/icons-react";
import { memo, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { ApplicationSchemaField, ApplicationStatus } from "@/types";

import {
  FILTER_OPS,
  filterCount,
  type FilterInput,
  makeFieldFilter,
} from "../filters";
import type { FieldFilter } from "../types";

// Review status, unreleased decisions included, so sponsors can plan ahead.
const STATUS_OPTIONS = [
  { value: "all", label: "All statuses" },
  { value: "accepted", label: "Accepted" },
  { value: "waitlisted", label: "Waitlisted" },
  { value: "rejected", label: "Rejected" },
  { value: "submitted", label: "Submitted" },
];

const PRIORITY_OPTIONS = [
  { value: "all", label: "All applicants" },
  { value: "priority", label: "Submitted by the priority deadline" },
];

const CHECK_IN_OPTIONS = [
  { value: "any", label: "Any check-in status" },
  { value: "true", label: "Checked in" },
  { value: "false", label: "Not checked in" },
];

const CHECKBOX_OPTIONS = [
  { value: "true", label: "Yes" },
  { value: "false", label: "No" },
];

interface FieldFiltersDialogProps {
  fields: ApplicationSchemaField[];
  filters: Record<string, FieldFilter>;
  status: ApplicationStatus | null;
  onStatusChange: (status: ApplicationStatus | null) => void;
  /** Hidden when null: with no deadline set nobody is priority. */
  priority: boolean | null;
  onPriorityChange: (priority: boolean) => void;
  checkedIn: boolean | null;
  onCheckedInChange: (checkedIn: boolean | null) => void;
  onFilterChange: (fieldId: string, filter: FieldFilter | null) => void;
  onClearAll: () => void;
  /** The active filters, one label each, listed on hover. */
  activeLabels: string[];
}

/**
 * The Filters button and its dialog: status, priority and check-in, then one section per visible
 * field, each with the control its type needs. Changes apply as they are made.
 */
export const FieldFiltersDialog = memo(function FieldFiltersDialog({
  fields,
  filters,
  status,
  onStatusChange,
  priority,
  onPriorityChange,
  checkedIn,
  onCheckedInChange,
  onFilterChange,
  onClearAll,
  activeLabels,
}: FieldFiltersDialogProps) {
  const filterable = fields.filter((field) => FILTER_OPS[field.type]);
  const active =
    Object.keys(filters).length +
    Number(status !== null) +
    Number(!!priority) +
    Number(checkedIn !== null);

  return (
    <Dialog>
      {/* Active filters turn the button the site blue, like the badges. */}
      <Tooltip>
        <TooltipTrigger asChild>
          <DialogTrigger asChild>
            <Button
              variant={active > 0 ? "default" : "outline"}
              size="sm"
              className="gap-1.5 font-normal"
            >
              <IconAdjustmentsHorizontal className="size-4" />
              Filters
              {active > 0 && (
                <Badge className="border-transparent bg-white/25 px-1.5 py-0 text-xs text-white">
                  {active}
                </Badge>
              )}
            </Button>
          </DialogTrigger>
        </TooltipTrigger>
        <TooltipContent>
          {activeLabels.length > 0 ? (
            <ul className="space-y-0.5">
              {activeLabels.map((label) => (
                <li key={label}>{label}</li>
              ))}
            </ul>
          ) : (
            "Filter by status, check-in or answers"
          )}
        </TooltipContent>
      </Tooltip>
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>Filters</DialogTitle>
          <DialogDescription>
            Narrow applicants by status, priority, check-in or their answers.
            Every filter must match.
          </DialogDescription>
        </DialogHeader>
        {/* One scrolling column of fields; two side by side from md up. The
            grid draws the dividers: a line between rows, and from md a line
            down the middle (left border on every right-hand cell, and a right
            border on a lone last cell so the line still runs past it). */}
        <div className="-mx-6 grid min-h-0 flex-1 content-start overflow-y-auto border-y md:grid-cols-2 [&>*+*]:border-t md:[&>*:nth-child(2)]:border-t-0 md:[&>*:nth-child(even)]:border-l md:[&>*:last-child:nth-child(odd)]:border-r">
          <RadioSection
            id="filter-status"
            title="Status"
            options={STATUS_OPTIONS}
            value={status ?? "all"}
            onChange={(value) =>
              onStatusChange(
                value === "all" ? null : (value as ApplicationStatus),
              )
            }
          />
          {priority !== null && (
            <RadioSection
              id="filter-priority"
              title="Priority"
              options={PRIORITY_OPTIONS}
              value={priority ? "priority" : "all"}
              onChange={(value) => onPriorityChange(value === "priority")}
            />
          )}
          <RadioSection
            id="filter-check-in"
            title="Check-in"
            options={CHECK_IN_OPTIONS}
            value={checkedIn === null ? "any" : String(checkedIn)}
            onChange={(value) =>
              onCheckedInChange(value === "any" ? null : value === "true")
            }
          />
          {filterable.map((field) => (
            <FieldFilterSection
              key={field.id}
              field={field}
              filter={filters[field.id]}
              onChange={(filter) => onFilterChange(field.id, filter)}
            />
          ))}
        </div>
        <DialogFooter>
          <Button
            variant="ghost"
            size="sm"
            disabled={active === 0}
            onClick={onClearAll}
          >
            Clear all
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
});

function RadioSection({
  id,
  title,
  options,
  value,
  onChange,
}: {
  id: string;
  title: string;
  options: { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <section className="space-y-3 px-6 py-4">
      <p id={id} className="text-sm font-medium">
        {title}
      </p>
      <RadioGroup
        aria-labelledby={id}
        value={value}
        onValueChange={onChange}
        className="gap-2"
      >
        {options.map((option) => (
          <div key={option.value} className="flex items-center gap-2">
            <RadioGroupItem
              id={`${id}-${option.value}`}
              value={option.value}
              className="cursor-pointer"
            />
            <Label
              htmlFor={`${id}-${option.value}`}
              className="cursor-pointer font-normal"
            >
              {option.label}
            </Label>
          </div>
        ))}
      </RadioGroup>
    </section>
  );
}

function FieldFilterSection({
  field,
  filter,
  onChange,
}: {
  field: ApplicationSchemaField;
  filter: FieldFilter | undefined;
  onChange: (filter: FieldFilter | null) => void;
}) {
  const count = filterCount(filter);
  const apply = (input: FilterInput) => onChange(makeFieldFilter(field, input));
  const op = FILTER_OPS[field.type];

  return (
    <section className="space-y-3 px-6 py-4">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-medium">
          {field.label}
          {count > 0 && <Badge className="px-1.5 py-0 text-xs">{count}</Badge>}
        </p>
        {filter && (
          <Button
            variant="ghost"
            size="sm"
            className="h-7"
            onClick={() => onChange(null)}
          >
            Clear
          </Button>
        )}
      </div>
      {/* key: a cleared filter resets the typed text and bounds */}
      {op === "range" ? (
        <RangeControl key={String(!!filter)} filter={filter} onApply={apply} />
      ) : op === "contains" ? (
        <ContainsControl
          key={String(!!filter)}
          filter={filter}
          onApply={apply}
        />
      ) : (
        <OptionsControl
          idPrefix={`filter-${field.id}`}
          options={
            field.type === "checkbox"
              ? CHECKBOX_OPTIONS
              : (field.options ?? []).map((o) => ({ value: o, label: o }))
          }
          single={field.type === "checkbox"}
          selected={filter?.values ?? []}
          onChange={(values) => apply({ values })}
        />
      )}
    </section>
  );
}

function OptionsControl({
  idPrefix,
  options,
  single,
  selected,
  onChange,
}: {
  idPrefix: string;
  options: { value: string; label: string }[];
  /** Picking one option drops the other (yes/no checkboxes). */
  single: boolean;
  selected: string[];
  onChange: (values: string[]) => void;
}) {
  if (options.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        This field has no options.
      </p>
    );
  }
  const toggle = (value: string, checked: boolean) => {
    if (single) onChange(checked ? [value] : []);
    else
      onChange(
        checked ? [...selected, value] : selected.filter((v) => v !== value),
      );
  };
  return (
    <div className="grid max-h-48 gap-2 overflow-y-auto sm:grid-cols-2">
      {options.map((option) => {
        const id = `${idPrefix}-${option.value}`;
        return (
          <div key={option.value} className="flex items-center gap-2">
            <Checkbox
              id={id}
              checked={selected.includes(option.value)}
              onCheckedChange={(checked) =>
                toggle(option.value, checked === true)
              }
            />
            <Label htmlFor={id} className="font-normal">
              {option.label}
            </Label>
          </div>
        );
      })}
    </div>
  );
}

function ContainsControl({
  filter,
  onApply,
}: {
  filter: FieldFilter | undefined;
  onApply: (input: FilterInput) => void;
}) {
  const [text, setText] = useState(filter?.values?.[0] ?? "");
  return (
    <form
      className="flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        onApply({ values: [text] });
      }}
    >
      <Input
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Contains…"
        aria-label="Contains"
        maxLength={200}
      />
      <Button type="submit" size="sm">
        Apply
      </Button>
    </form>
  );
}

function toNumber(value: string): number | null {
  if (value.trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function RangeControl({
  filter,
  onApply,
}: {
  filter: FieldFilter | undefined;
  onApply: (input: FilterInput) => void;
}) {
  const [min, setMin] = useState(filter?.min?.toString() ?? "");
  const [max, setMax] = useState(filter?.max?.toString() ?? "");
  return (
    <form
      className="flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        onApply({ min: toNumber(min), max: toNumber(max) });
      }}
    >
      <Input
        type="number"
        value={min}
        onChange={(e) => setMin(e.target.value)}
        placeholder="Min"
        aria-label="Minimum"
      />
      <Input
        type="number"
        value={max}
        onChange={(e) => setMax(e.target.value)}
        placeholder="Max"
        aria-label="Maximum"
      />
      <Button type="submit" size="sm">
        Apply
      </Button>
    </form>
  );
}
