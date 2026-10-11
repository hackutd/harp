import { IconChevronDown } from "@tabler/icons-react";
import { memo, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import type { ApplicationSchemaField } from "@/types";

import {
  FILTER_OPS,
  filterCount,
  type FilterInput,
  makeFieldFilter,
} from "../filters";
import type { FieldFilter } from "../types";

const CHECKBOX_OPTIONS = [
  { value: "true", label: "Yes" },
  { value: "false", label: "No" },
];

interface FieldFiltersProps {
  fields: ApplicationSchemaField[];
  filters: Record<string, FieldFilter>;
  onFilterChange: (fieldId: string, filter: FieldFilter | null) => void;
}

/** One filter button per visible field, each opening the control its type needs. */
export const FieldFilters = memo(function FieldFilters({
  fields,
  filters,
  onFilterChange,
}: FieldFiltersProps) {
  return (
    <>
      {fields
        .filter((field) => FILTER_OPS[field.type])
        .map((field) => (
          <FieldFilterButton
            key={field.id}
            field={field}
            filter={filters[field.id]}
            onChange={(filter) => onFilterChange(field.id, filter)}
          />
        ))}
    </>
  );
});

function FieldFilterButton({
  field,
  filter,
  onChange,
}: {
  field: ApplicationSchemaField;
  filter: FieldFilter | undefined;
  onChange: (filter: FieldFilter | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const count = filterCount(filter);
  const apply = (input: FilterInput) => onChange(makeFieldFilter(field, input));

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant={count > 0 ? "secondary" : "outline"}
          size="sm"
          className="max-w-56 gap-1.5"
        >
          <span className="truncate">{field.label}</span>
          {count > 0 && (
            <Badge variant="outline" className="px-1.5 py-0 text-xs">
              {count}
            </Badge>
          )}
          <IconChevronDown className="size-3.5 shrink-0 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 space-y-3">
        <p className="text-sm font-medium">{field.label}</p>
        {FILTER_OPS[field.type] === "range" ? (
          <RangeControl
            filter={filter}
            onApply={(input) => {
              apply(input);
              setOpen(false);
            }}
          />
        ) : FILTER_OPS[field.type] === "contains" ? (
          <ContainsControl
            filter={filter}
            onApply={(input) => {
              apply(input);
              setOpen(false);
            }}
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
        {filter && (
          <Button
            variant="ghost"
            size="sm"
            className="w-full"
            onClick={() => {
              onChange(null);
              setOpen(false);
            }}
          >
            Clear
          </Button>
        )}
      </PopoverContent>
    </Popover>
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
    <div className="max-h-64 space-y-2 overflow-y-auto">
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
        autoFocus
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
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        onApply({ min: toNumber(min), max: toNumber(max) });
      }}
    >
      <div className="flex gap-2">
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
      </div>
      <Button type="submit" size="sm" className="w-full">
        Apply
      </Button>
    </form>
  );
}
