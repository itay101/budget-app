import { formatBudgetMonth } from "@/lib/budgetMonth";

/**
 * Spending Breakdown and Trends (#246), as pure math over the rows
 * loadSpendingRows selects. Spending is the outflow, so a row's amount is
 * negated: a $40 purchase (-40_000) is 40_000 of spending, and a refund in
 * the same category nets it back down. Everything stays in integer
 * milliunits (AGENTS.md).
 */

export const SPENDING_UNCATEGORIZED_ID = "uncategorized";

export type SpendingRow = {
  /** Null for an Uncategorized row. */
  categoryId: string | null;
  date: Date;
  /** Milliunits. Negative = outflow. */
  amount: number;
};

export type SpendingCategoryMeta = {
  id: string;
  name: string;
  groupId: string;
  groupName: string;
};

export type SpendingLine = {
  id: string;
  name: string;
  /** Spending per month, in the order of the report's `months`. */
  monthTotals: number[];
  total: number;
};

export type SpendingGroup = SpendingLine & { categories: SpendingLine[] };

export type SpendingReport = {
  /** `YYYY-MM`, oldest first. */
  months: string[];
  monthTotals: number[];
  total: number;
  /** The total over the number of months in range, rounded to whole milliunits. */
  averagePerMonth: number;
  /** Largest spending first; groups and categories with no activity are left out. */
  groups: SpendingGroup[];
};

/** Integer division rounded half away from zero, without float math on the amount. */
export function roundDiv(milliunits: number, parts: number): number {
  if (!Number.isSafeInteger(milliunits) || !Number.isSafeInteger(parts) || parts <= 0) {
    throw new RangeError(`roundDiv needs integer milliunits and a positive integer divisor, got ${milliunits} / ${parts}`);
  }
  const sign = milliunits < 0 ? -1 : 1;
  const abs = Math.abs(milliunits);
  const quotient = (abs - (abs % parts)) / parts;
  return sign * (abs % parts >= parts - (abs % parts) ? quotient + 1 : quotient);
}

function byTotalThenName(a: SpendingLine, b: SpendingLine): number {
  return b.total - a.total || a.name.localeCompare(b.name);
}

function isActive(line: SpendingLine): boolean {
  return line.monthTotals.some((m) => m !== 0);
}

/** Spending per category id (Uncategorized under SPENDING_UNCATEGORIZED_ID), one total per month. */
function spendingByCategory(
  rows: SpendingRow[],
  known: Map<string, SpendingCategoryMeta>,
  months: string[],
): Map<string, number[]> {
  const monthIndex = new Map(months.map((m, i) => [m, i]));
  const perCategory = new Map<string, number[]>();
  for (const row of rows) {
    const index = monthIndex.get(formatBudgetMonth(row.date));
    const id = row.categoryId ?? SPENDING_UNCATEGORIZED_ID;
    // A row outside the range, or in a category that isn't in the list (a
    // system category the query should have left out), is skipped rather
    // than shown under an unknown name.
    if (index === undefined || (id !== SPENDING_UNCATEGORIZED_ID && !known.has(id))) continue;
    const totals = perCategory.get(id) ?? months.map(() => 0);
    totals[index] -= row.amount;
    perCategory.set(id, totals);
  }
  return perCategory;
}

function toLine(id: string, name: string, monthTotals: number[]): SpendingLine {
  return { id, name, monthTotals, total: monthTotals.reduce((a, b) => a + b, 0) };
}

const UNCATEGORIZED_META: SpendingCategoryMeta = {
  id: SPENDING_UNCATEGORIZED_ID,
  name: "Uncategorized",
  groupId: SPENDING_UNCATEGORIZED_ID,
  groupName: "Uncategorized",
};

function addToGroup(groups: Map<string, SpendingGroup>, meta: SpendingCategoryMeta, line: SpendingLine) {
  const group = groups.get(meta.groupId) ?? {
    ...toLine(meta.groupId, meta.groupName, line.monthTotals.map(() => 0)),
    categories: [],
  };
  group.categories.push(line);
  line.monthTotals.forEach((amount, i) => (group.monthTotals[i] += amount));
  group.total += line.total;
  groups.set(meta.groupId, group);
}

/** Gathers each active category under its group, largest spending first. */
function groupLines(perCategory: Map<string, number[]>, known: Map<string, SpendingCategoryMeta>): SpendingGroup[] {
  const groups = new Map<string, SpendingGroup>();
  for (const [id, monthTotals] of perCategory) {
    const meta = known.get(id) ?? UNCATEGORIZED_META;
    const line = toLine(id, meta.name, monthTotals);
    if (isActive(line)) addToGroup(groups, meta, line);
  }
  const sorted = [...groups.values()].filter(isActive).sort(byTotalThenName);
  for (const group of sorted) group.categories.sort(byTotalThenName);
  return sorted;
}

export function buildSpendingReport({
  rows,
  categories,
  months,
}: {
  rows: SpendingRow[];
  categories: SpendingCategoryMeta[];
  months: string[];
}): SpendingReport {
  const known = new Map(categories.map((c) => [c.id, c]));
  const groups = groupLines(spendingByCategory(rows, known, months), known);
  const monthTotals = months.map((_, i) => groups.reduce((sum, g) => sum + g.monthTotals[i], 0));
  const total = monthTotals.reduce((a, b) => a + b, 0);
  return {
    months,
    monthTotals,
    total,
    averagePerMonth: months.length === 0 ? 0 : roundDiv(total, months.length),
    groups,
  };
}
