import type { ApplicationSchemaField, FieldType } from "@/types";

import type {
  FieldFilter,
  FilterOp,
  PageParams,
  SponsorConfig,
  SponsorQuery,
} from "./types";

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
  booth: false,
  priority: false,
  interest: false,
  status: null,
  filters: {},
};

/**
 * What the list opens on, and what Reset returns to: accepted applicants,
 * plus Priority and Interest once a deadline (and for Interest, its question
 * and on-site interviews) is set, since without one they match nobody.
 */
export function defaultQuery(
  config: SponsorConfig | null,
  starredOnly: boolean,
): SponsorQuery {
  const deadline = !!config?.priority_deadline;
  return {
    ...EMPTY_QUERY,
    starred: starredOnly,
    status: "accepted",
    priority: deadline,
    interest:
      deadline && !!config?.interest_configured && !!config.onsite_interviews,
  };
}

/** Whether the query is still the default one, so Reset has nothing to do. */
export function isDefaultQuery(
  query: SponsorQuery,
  defaults: SponsorQuery,
): boolean {
  return (
    query.search.trim() === "" &&
    Object.keys(query.filters).length === 0 &&
    query.checkedIn === defaults.checkedIn &&
    query.starred === defaults.starred &&
    query.viewed === defaults.viewed &&
    query.booth === defaults.booth &&
    query.priority === defaults.priority &&
    query.interest === defaults.interest &&
    query.status === defaults.status
  );
}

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

/**
 * One short label per active filter, for the summary above the list. Search
 * is left out: the summary quotes it separately.
 */
export function describeFilters(
  query: SponsorQuery,
  fields: readonly ApplicationSchemaField[],
  starredOnly: boolean,
): string[] {
  const labels: string[] = [];
  if (query.status) {
    labels.push(query.status[0].toUpperCase() + query.status.slice(1));
  }
  if (query.priority) labels.push("Priority");
  if (query.interest) labels.push("On-site interviews interest");
  if (query.checkedIn !== null) {
    labels.push(query.checkedIn ? "Checked in" : "Not checked in");
  }
  if (query.starred && !starredOnly) labels.push("Starred");
  if (query.viewed !== null) {
    labels.push(query.viewed ? "Viewed" : "Not viewed");
  }
  if (query.booth) labels.push("Booth visitors");
  for (const filter of Object.values(query.filters)) {
    const name =
      fields.find((f) => f.id === filter.field)?.label ?? filter.field;
    const values = filter.values ?? [];
    if (filter.op === "range") {
      const { min, max } = filter;
      const bound =
        min !== undefined && max !== undefined
          ? `${min}–${max}`
          : min !== undefined
            ? `≥ ${min}`
            : `≤ ${max}`;
      labels.push(`${name}: ${bound}`);
    } else if (filter.op === "contains") {
      labels.push(`${name} contains "${values[0]}"`);
    } else if (filter.op === "checked") {
      labels.push(`${name}: ${values[0] === "true" ? "Yes" : "No"}`);
    } else {
      labels.push(`${name}: ${values.join(", ")}`);
    }
  }
  return labels;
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
  if (query.booth) params.set("booth", "true");
  if (query.priority) params.set("priority", "true");
  if (query.interest) params.set("interest", "true");
  if (query.status) params.set("status", query.status);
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
