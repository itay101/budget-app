/**
 * The money math of Delete Category (ADR 0012), kept pure so it can be
 * tested without a database. deleteCategory applies the plan this returns.
 * Amounts are integer milliunits (src/lib/money.ts).
 */

/** deleteCategory's refusal when transactions exist but no replacement was picked. */
export const DELETE_CATEGORY_NEEDS_REPLACEMENT =
  "This category has transactions. Pick a category to move them to.";

/** deleteCategory's refusal when a transaction was added to the category
 * while it was being deleted; nothing is changed. */
export const DELETE_CATEGORY_CHANGED =
  "A transaction was added to this category while it was being deleted. Try again.";

export interface CategoryMonthAmount {
  id: string;
  /** A Budget Month: the UTC first of the month. */
  month: Date;
  budgeted: number;
}

export interface CategoryMergePlan {
  /** Rows the replacement has no row for that month: re-point them. */
  moves: { id: string; month: Date }[];
  /** Months both have a row: add the deleted row's amount onto the
   * replacement's row, then drop the deleted row. */
  sums: {
    replacementRowId: string;
    droppedRowId: string;
    month: Date;
    before: number;
    after: number;
  }[];
}

/**
 * Works out how the deleted category's assignments merge into the
 * replacement's. Every month's total assigned is unchanged by the plan,
 * so Ready to Assign is too (deleted $50 + replacement $30 in May = $80).
 */
export function planCategoryMerge(
  deletedMonths: readonly CategoryMonthAmount[],
  replacementMonths: readonly CategoryMonthAmount[],
): CategoryMergePlan {
  const replacementByMonth = new Map(replacementMonths.map((row) => [row.month.getTime(), row]));
  const plan: CategoryMergePlan = { moves: [], sums: [] };
  for (const row of deletedMonths) {
    const target = replacementByMonth.get(row.month.getTime());
    if (target) {
      plan.sums.push({
        replacementRowId: target.id,
        droppedRowId: row.id,
        month: row.month,
        before: target.budgeted,
        after: target.budgeted + row.budgeted,
      });
    } else {
      plan.moves.push({ id: row.id, month: row.month });
    }
  }
  return plan;
}

/**
 * What a delete without transactions returns to Ready to Assign: the sum
 * of every month's assignment, and how many months had a non-zero one.
 * Shown in the confirm dialog.
 */
export function deleteSummary(months: readonly { budgeted: number }[]): {
  assignedTotal: number;
  monthCount: number;
} {
  let assignedTotal = 0;
  let monthCount = 0;
  for (const { budgeted } of months) {
    if (budgeted === 0) continue;
    assignedTotal += budgeted;
    monthCount += 1;
  }
  return { assignedTotal, monthCount };
}

/** What the Delete Category dialog says about one category. */
export interface CategoryDeleteInfo {
  /** Every transaction in the category, on- and off-budget. */
  transactionCount: number;
  /** Assigned across all months, past and future, milliunits. */
  assignedTotal: number;
  /** Months with a non-zero assignment. */
  monthCount: number;
}

type ReplacementGroup = { id: string; name: string; categories: { id: string; name: string }[] };

/**
 * The Delete Category picker's options, grouped like the budget page:
 * each real group with its visible categories, then a "Hidden" group with
 * the hidden ones (ADR 0012). Groups left empty are dropped. Inflow: Ready
 * to Assign never reaches the budget page's options, and Uncategorized
 * isn't a category, so neither is offered.
 */
export function replacementOptionsFor(
  groups: readonly ReplacementGroup[],
  hiddenIds: ReadonlySet<string>,
): ReplacementGroup[] {
  const strip = (c: { id: string; name: string }) => ({ id: c.id, name: c.name });
  const visible = groups
    .map((group) => ({
      id: group.id,
      name: group.name,
      categories: group.categories.filter((c) => !hiddenIds.has(c.id)).map(strip),
    }))
    .filter((group) => group.categories.length > 0);
  const hidden = groups.flatMap((group) => group.categories.filter((c) => hiddenIds.has(c.id)).map(strip));
  return hidden.length > 0 ? [...visible, { id: "hidden", name: "Hidden", categories: hidden }] : visible;
}
