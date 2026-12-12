import { addMonths, formatBudgetMonth, parseBudgetMonth } from "@/lib/budgetMonth";

/**
 * The filter bar every Reflect report shares (#246): a range of whole
 * Budget Months, and optionally the accounts and categories to include.
 * Everything lives in the URL (`?range=6m`, or `?from=2026-01&to=2026-06`,
 * plus repeated `account=` / `category=` params) so a report is a plain
 * server render of its link.
 */

export type ReflectPreset = "this-month" | "3m" | "6m" | "12m" | "ytd";

export const REFLECT_PRESETS: { key: ReflectPreset; label: string }[] = [
  { key: "this-month", label: "This month" },
  { key: "3m", label: "Last 3 months" },
  { key: "6m", label: "Last 6 months" },
  { key: "12m", label: "Last 12 months" },
  { key: "ytd", label: "Year to date" },
];

const DEFAULT_REFLECT_PRESET: ReflectPreset = "6m";

/** A custom range never spans more than this many months. */
export const MAX_REFLECT_MONTHS = 60;

/** The `category=` value that stands for the Uncategorized row. */
export const REFLECT_UNCATEGORIZED = "uncategorized";

export type ReflectFilters = {
  /** First month in range: UTC first of the month. */
  from: Date;
  /** Last month in range (inclusive): UTC first of the month. */
  to: Date;
  /** The preset the range came from, or null for a custom range. */
  preset: ReflectPreset | null;
  /** Empty means every account. */
  accountIds: string[];
  /** Empty means every category; may hold REFLECT_UNCATEGORIZED. */
  categoryIds: string[];
};

type Params = { [key: string]: string | string[] | undefined };

function isPreset(value: unknown): value is ReflectPreset {
  return REFLECT_PRESETS.some((p) => p.key === value);
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function all(value: string | string[] | undefined): string[] {
  const list = Array.isArray(value) ? value : value === undefined ? [] : [value];
  return [...new Set(list.filter((v) => v !== ""))];
}

/** The {from, to} months a preset covers, ending at `current`. */
export function presetMonthRange(preset: ReflectPreset, current: Date): { from: Date; to: Date } {
  switch (preset) {
    case "this-month":
      return { from: current, to: current };
    case "3m":
      return { from: addMonths(current, -2), to: current };
    case "6m":
      return { from: addMonths(current, -5), to: current };
    case "12m":
      return { from: addMonths(current, -11), to: current };
    case "ytd":
      return { from: new Date(Date.UTC(current.getUTCFullYear(), 0, 1)), to: current };
  }
}

/**
 * Reads the filters from a page's search params. A valid `from`/`to` pair
 * is a custom range (swapped if backwards, and cut to its last
 * MAX_REFLECT_MONTHS months); otherwise `range` picks a preset, and a
 * missing or unknown one falls back to DEFAULT_REFLECT_PRESET.
 */
export function parseReflectFilters(params: Params, current: Date): ReflectFilters {
  const accountIds = all(params.account);
  const categoryIds = all(params.category);

  const fromParam = parseBudgetMonth(first(params.from) ?? "");
  const toParam = parseBudgetMonth(first(params.to) ?? "");
  if (fromParam && toParam) {
    let [from, to] = fromParam <= toParam ? [fromParam, toParam] : [toParam, fromParam];
    const earliest = addMonths(to, -(MAX_REFLECT_MONTHS - 1));
    if (from < earliest) from = earliest;
    return { from, to, preset: null, accountIds, categoryIds };
  }

  const range = first(params.range);
  const preset = isPreset(range) ? range : DEFAULT_REFLECT_PRESET;
  return { ...presetMonthRange(preset, current), preset, accountIds, categoryIds };
}

/** Every month from `from` to `to`, inclusive, as `YYYY-MM`. */
export function monthsInRange(from: Date, to: Date): string[] {
  const months: string[] = [];
  for (let m = from; m <= to; m = addMonths(m, 1)) months.push(formatBudgetMonth(m));
  return months;
}

/**
 * The query string for a filter state, so a preset link or a tab keeps the
 * accounts and categories already chosen. A preset writes `range`; a
 * custom range writes `from`/`to`.
 */
export function reflectQuery(filters: ReflectFilters): string {
  const params = new URLSearchParams();
  if (filters.preset) {
    params.set("range", filters.preset);
  } else {
    params.set("from", formatBudgetMonth(filters.from));
    params.set("to", formatBudgetMonth(filters.to));
  }
  for (const id of filters.accountIds) params.append("account", id);
  for (const id of filters.categoryIds) params.append("category", id);
  return params.toString();
}
