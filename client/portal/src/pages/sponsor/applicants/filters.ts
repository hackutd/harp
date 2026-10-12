import type { ApplicationSchemaField, FieldType } from "@/types";

import type { FieldFilter, FilterOp, PageParams, SponsorQuery } from "./types";

/** The one operator the API accepts for each filterable field type. */
export const FILTER_OPS: Partial<Record<FieldType, FilterOp>> = {
  select: "in",
  multi_select: "any",
  text: "contains",
  textarea: "contains",
  phone: "contains",
  number: "range",
  checkbox: "checked",
};

export const EMPTY_QUERY: SponsorQuery = {
  search: "",
  checkedIn: null,
  starred: false,
  viewed: null,
  priority: false,
  interest: false,
  filters: {},
};

export interface FilterInput {
  values?: readonly string[];
  min?: number | null;
  max?: number | null;
}

/**
 * The filter a field's control describes, or null when it narrows nothing
 * (no options picked, blank text, no bounds).
 */
export function makeFieldFilter(
  field: ApplicationSchemaField,
  input: FilterInput,
): FieldFilter | null {
  const op = FILTER_OPS[field.type];
  if (!op) return null;

  if (op === "range") {
    const min = input.min ?? undefined;
    const max = input.max ?? undefined;
    if (min === undefined && max === undefined) return null;
    return {
      field: field.id,
      op,
      ...(min !== undefined && { min }),
      ...(max !== undefined && { max }),
    };
  }

  const values = (input.values ?? []).map((v) => v.trim()).filter(Boolean);
  if (values.length === 0) return null;
  return {
    field: field.id,
    op,
    values: op === "contains" || op === "checked" ? values.slice(0, 1) : values,
  };
}

/** How many choices a filter holds, for the count on its button. */
export function filterCount(filter: FieldFilter | undefined): number {
  if (!filter) return 0;
  if (filter.op === "range") return 1;
  return filter.values?.length ?? 0;
}

/** Query params for the list, the CSV export, and the resume zip. */
export function buildSponsorParams(
  query: SponsorQuery,
  page: PageParams = {},
): URLSearchParams {
  const params = new URLSearchParams();
  const search = query.search.trim();
  if (search.length >= 2) params.set("search", search);
  if (query.checkedIn !== null) {
    params.set("checked_in", String(query.checkedIn));
  }
  if (query.starred) params.set("starred", "true");
  if (query.viewed !== null) params.set("viewed", String(query.viewed));
  if (query.priority) params.set("priority", "true");
  if (query.interest) params.set("interest", "true");
  const filters = Object.values(query.filters);
  if (filters.length > 0) params.set("filters", JSON.stringify(filters));
  if (page.cursor) params.set("cursor", page.cursor);
  if (page.direction) params.set("direction", page.direction);
  return params;
}

/** Download params for a bulk selection: exactly the ticked applicants. */
export function selectionParams(ids: Iterable<string>): URLSearchParams {
  return new URLSearchParams({ ids: [...ids].join(",") });
}
