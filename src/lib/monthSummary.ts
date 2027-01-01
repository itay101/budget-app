/**
 * The Month Summary (CONTEXT.md, #181, #227): one Budget Month's totals in
 * the Ready to Assign drawer,
 *
 *   Carried Over + Assigned + Activity = Available,
 *
 * then cash Overspending, Credit Overspending, Underfunded, Cost to Be Me
 * and, when it's higher, next month's Cost to Be Me. Every line is
 * derived from the figures getBudgetMonthRows already works out per row,
 * except Expected Income (#184, ADR 0017), the one figure the user types
 * in, which is compared with Cost to Be Me.
 *
 * It counts every category, hidden ones and Payment Categories included,
 * plus the Uncategorized row. Inflow: Ready to Assign is never a row, so it
 * never counts. Amounts are milliunits (src/lib/money.ts).
 */

import { effectiveTarget, needFor, planTotals, type Target, type TargetNeed, type TargetRow } from "@/lib/targets";

export interface MonthSummary {
  /** Σ max(0, Available(M−1)): overspent categories carry over nothing. */
  carriedOver: number;
  assigned: number;
  activity: number;
  /** carriedOver + assigned + activity. */
  available: number;
  /** Cash overspending to cover this month. Hidden at 0. */
  cashOverspending: number;
  /** Card spending nothing covered. Hidden at 0; never lowers Ready to Assign. */
  creditOverspending: number;
  /** The plan's Underfunded (ADR 0011), as the budget page's banner shows it. */
  underfunded: number;
  costToBeMe: number;
  /** Next month's Cost to Be Me, or null unless it is higher than this month's. */
  nextMonthCostToBeMe: number | null;
  /** The Expected Income in effect this month, or null when none is set. */
  expectedIncome: number | null;
  /** expectedIncome − costToBeMe: a surplus when ≥ 0, a shortfall below.
   * Null when no Expected Income is set. */
  expectedIncomeLeftOver: number | null;
}

/** The figures of one row the summary reads. */
export interface MonthSummaryRow {
  carriedIn: number;
  budgeted: number;
  activity: number;
  available: number;
  /** Cash overspending this month, positive. */
  overspending: number;
  creditOverspending: number;
  target: Target | null;
  need: TargetNeed | null;
}

/** The Uncategorized row's figures: no Target and nothing assigned. */
export interface MonthSummaryUncategorized {
  carriedIn: number;
  activity: number;
  available: number;
  cashOverspending: number;
  creditOverspending: number;
}

export function monthSummaryFor({
  rows,
  uncategorized,
  nextMonthCostToBeMe,
  expectedIncome = null,
}: {
  rows: readonly MonthSummaryRow[];
  uncategorized: MonthSummaryUncategorized;
  nextMonthCostToBeMe: number;
  /** The Expected Income in effect this month (effectiveExpectedIncome). */
  expectedIncome?: number | null;
}): MonthSummary {
  const all: MonthSummaryRow[] = [
    ...rows,
    {
      carriedIn: uncategorized.carriedIn,
      budgeted: 0,
      activity: uncategorized.activity,
      available: uncategorized.available,
      overspending: uncategorized.cashOverspending,
      creditOverspending: uncategorized.creditOverspending,
      target: null,
      need: null,
    },
  ];
  let carriedOver = 0;
  let assigned = 0;
  let activity = 0;
  let creditOverspending = 0;
  for (const row of all) {
    carriedOver += row.carriedIn;
    assigned += row.budgeted;
    activity += row.activity;
    creditOverspending += row.creditOverspending;
  }
  const totals = planTotals(all);
  return {
    carriedOver,
    assigned,
    activity,
    available: carriedOver + assigned + activity,
    cashOverspending: totals.overspending,
    creditOverspending,
    underfunded: totals.underfunded,
    costToBeMe: totals.costToBeMe,
    nextMonthCostToBeMe: nextMonthCostToBeMe > totals.costToBeMe ? nextMonthCostToBeMe : null,
    expectedIncome,
    expectedIncomeLeftOver: expectedIncome === null ? null : expectedIncome - totals.costToBeMe,
  };
}

/** What a category needs to work out its ask in the month after this one. */
export interface NextMonthTargetInput {
  /** Every stored target row: next month may start a new one. */
  targets: TargetRow[];
  /** This month's Available: next month carries in max(0, ·). */
  available: number;
  /** Assignments by Budget Month, through this month at least. A yearly
   * Set aside counts its cycle's. */
  assignedByMonth: Map<string, number> | undefined;
}

/**
 * Next month's Cost to Be Me: the sum of every target's ask in `nextMonth`,
 * undated Have a balance targets left out as planTotals does. An ask
 * doesn't depend on that month's assigned amount or snooze, so nothing
 * past this month needs loading. When `nextMonth` is still ahead, a Refill
 * up to asks for its full amount (ADR 0048).
 */
export function nextMonthCostToBeMe(
  categories: readonly NextMonthTargetInput[],
  nextMonth: Date,
  future = false,
): number {
  let total = 0;
  for (const category of categories) {
    const target = effectiveTarget(category.targets, nextMonth);
    if (!target || (target.kind === "BALANCE" && !target.dueDate)) continue;
    const funding = {
      carriedIn: Math.max(0, category.available),
      assigned: 0,
      assignedByMonth: category.assignedByMonth,
      future,
    };
    total += needFor(target, funding, nextMonth).ask;
  }
  return total;
}
