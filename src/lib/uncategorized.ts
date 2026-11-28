/**
 * The budget page's pinned Uncategorized row (#225, CONTEXT.md). Not a
 * real Category: assigned is always 0, there is no Target, and Move Money /
 * Auto-Assign never offer it. Visibility and the "N need a category"
 * count are pure so the rule is unit-testable without Prisma.
 */

/** Whether the Uncategorized row shows for the viewed Budget Month. */
export function shouldShowUncategorizedRow({
  transactionCount,
  available,
}: {
  /** On-budget, non-Transfer transactions with no category in that month. */
  transactionCount: number;
  /** Rolled Available for that month (ADR 0009); Budgeted is always 0. */
  available: number;
}): boolean {
  return transactionCount > 0 || available !== 0;
}

/**
 * Quick-filter empty copy: suppress when the pinned Uncategorized row is
 * showing, because the table isn't empty of work for the user (#225).
 */
export function budgetEmptyMessage(
  emptyMessage: string | null,
  uncategorizedVisible: boolean,
): string | null {
  return uncategorizedVisible ? null : emptyMessage;
}

/** The figures the budget page needs for the Uncategorized row. */
export type UncategorizedRow = {
  /** This month's activity (sum of those transactions). */
  activity: number;
  /** Available carried in + this month's activity (assigned is always 0). */
  available: number;
  /** max(0, Available of the month before). */
  carriedIn: number;
  /** Cash overspending this month: how far Available is below 0, else 0. */
  overspending: number;
  /** How many uncategorized transactions fall in the viewed month. */
  transactionCount: number;
};
