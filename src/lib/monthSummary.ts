/**
 * Month Summary for the Ready to Assign drawer (#227, #181).
 *
 * Pure, Prisma-free totals for one Budget Month: Carried Over + Assigned +
 * Activity = Available, then the overspending and target lines. Every
 * ordinary category counts (hidden and Payment Categories included), plus
 * the Uncategorized row when present. Inflow: Ready to Assign never does —
 * its money is Ready to Assign itself, not a budget-row Available.
 *
 * Expected Income is out of scope (#184).
 */

import { effectiveTarget, needFor, type TargetRow } from "@/lib/targets";

/** One budget row's numbers for the viewed month, in milliunits. */
export interface MonthSummaryRow {
  /** max(0, Available(M−1)) — what this row brings into M. */
  carriedIn: number;
  /** Assigned in M. */
  assigned: number;
  /** Activity in M. */
  activity: number;
  /** Available in M: carriedIn + assigned + activity. */
  available: number;
  /** Cash overspending in M (red). Credit overspending is separate. */
  cashOverspending: number;
  /** Credit Overspending in M (amber). Never lowers Ready to Assign. */
  creditOverspending: number;
}

export interface MonthSummary {
  /** Σ carriedIn across every included row. */
  carriedOver: number;
  assigned: number;
  activity: number;
  available: number;
  /** Σ cash overspending; the UI hides the line at $0. */
  cashOverspending: number;
  /** Σ credit overspending; the UI hides the line at $0. */
  creditOverspending: number;
  /** Plan-level Underfunded (ADR 0011): targets still needed + cash overspending. */
  underfunded: number;
  /** Cost to Be Me for this month (ADR 0011). */
  costToBeMe: number;
  /**
   * Next month's Cost to Be Me, only when it's higher than this month's.
   * Null when equal or lower — the drawer omits the line.
   */
  nextMonthCostToBeMe: number | null;
}

/**
 * Aggregate the Month summary lines for one Budget Month. `plan` is the
 * same planTotals the budget page already shows (Underfunded / Cost to Be
 * Me), so the drawer can't drift from the quick-filter banner. Pass every
 * ordinary category plus Uncategorized when the row is shown; never pass
 * Inflow: Ready to Assign.
 */
export function monthSummaryFor(
  rows: MonthSummaryRow[],
  plan: { underfunded: number; costToBeMe: number },
  nextMonthCostToBeMe: number,
): MonthSummary {
  const totals = {
    carriedOver: 0,
    assigned: 0,
    activity: 0,
    available: 0,
    cashOverspending: 0,
    creditOverspending: 0,
  };
  for (const row of rows) {
    totals.carriedOver += row.carriedIn;
    totals.assigned += row.assigned;
    totals.activity += row.activity;
    totals.available += row.available;
    totals.cashOverspending += row.cashOverspending;
    totals.creditOverspending += row.creditOverspending;
  }
  return {
    ...totals,
    underfunded: plan.underfunded,
    costToBeMe: plan.costToBeMe,
    nextMonthCostToBeMe:
      nextMonthCostToBeMe > plan.costToBeMe ? nextMonthCostToBeMe : null,
  };
}

/**
 * Cost to Be Me for the month after the viewed one: each category's ask
 * under the Targets in effect then, with carried-in = max(0, Available(M)).
 * Undated Have-a-balance targets are left out (ADR 0011). Ask doesn't use
 * next month's assigned amount, so this needs no extra load bound.
 */
export function costToBeMeForMonth(
  categories: {
    available: number;
    targets: TargetRow[];
    assignedByMonth?: Map<string, number>;
  }[],
  month: Date,
): number {
  let total = 0;
  for (const category of categories) {
    const target = effectiveTarget(category.targets, month);
    if (!target) continue;
    const undatedBalance = target.kind === "BALANCE" && !target.dueDate;
    if (undatedBalance) continue;
    const need = needFor(
      target,
      {
        carriedIn: Math.max(0, category.available),
        assigned: 0,
        assignedByMonth: category.assignedByMonth,
      },
      month,
    );
    total += need.ask;
  }
  return total;
}
