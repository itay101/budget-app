import { addMonths, formatBudgetMonth } from "@/lib/budgetMonth";
import { UserError } from "@/lib/userError";

/**
 * Per-category, per-month totals in milliunits: category id → Budget Month
 * (`YYYY-MM`) → amount. getBudgetMonthRows builds them from assignments
 * and a per-month activity query, and passes them in as plain `Map`s, so
 * the math here doesn't need to know Prisma's result shapes.
 */
export type MonthlyTotals = Map<string, Map<string, number>>;

/** One category's month-by-month amounts (Budget Month → milliunits). */
type ByMonth = Map<string, number>;

/**
 * Walks one category's months in order by ADR 0009's rollover rule,
 *
 *   Available(M) = max(0, Available(M-1)) + assigned(M) + activity(M),
 *
 * up to but not including `before`, and returns the Available carried in
 * to `before` plus each earlier month's cash overspending: how far that
 * month ended below 0, which comes out of the next month's Ready to
 * Assign. Only months with an assignment or activity are visited: a month
 * with neither just re-applies the max(0, ·), so it can't overspend.
 *
 * balanceFor (src/lib/budget.ts) and readyToAssignFor both use this one
 * fold, so a category's Available and the overspending Ready to Assign
 * absorbs can't drift apart.
 */
export function rollForward(
  assigned: ByMonth | undefined,
  activity: ByMonth | undefined,
  before: string,
): { carriedIn: number; overspentByMonth: ByMonth } {
  // YYYY-MM keys sort chronologically as strings.
  const months = [...new Set([...(assigned?.keys() ?? []), ...(activity?.keys() ?? [])])]
    .filter((key) => key < before)
    .sort();

  let available = 0;
  const overspentByMonth: ByMonth = new Map();
  for (const key of months) {
    available = Math.max(0, available) + (assigned?.get(key) ?? 0) + (activity?.get(key) ?? 0);
    if (available < 0) overspentByMonth.set(key, -available);
  }
  return { carriedIn: Math.max(0, available), overspentByMonth };
}

export type ReadyToAssignState = "positive" | "zero" | "negative";

/**
 * A Budget Month's Ready to Assign and the Breakdown lines that add up to
 * it (#136), all in milliunits. Every line is a positive amount except
 * `leftOver`, which can be negative; the sign shown is the line's role:
 *
 *   total = leftOver + inflow + debtInflow − overspent − assigned − assignedFuture
 */
export interface ReadyToAssignBreakdown {
  /** Last month's Ready to Assign before this month's and later months'
   * assignments come out. Negative when last month was over-assigned. */
  leftOver: number;
  /** Inflow: Ready to Assign income dated this month. */
  inflow: number;
  /** Money moved this month from a card or line of credit into a cash
   * account, such as a cash advance (ADR 0044, YNAB's "Inflow from Debt
   * Account"). Absent when there's none. */
  debtInflow?: number;
  /** Cash overspending at the end of last month, across every category,
   * hidden ones and Uncategorized included. */
  overspent: number;
  /** Assigned this month, across every category. */
  assigned: number;
  /** Assigned in any later month. Only for the current month and later
   * (ADR 0009): an earlier month shows its own figure, so this is 0. */
  assignedFuture: number;
  total: number;
  state: ReadyToAssignState;
}

export interface ReadyToAssignInput {
  /** The viewed Budget Month (a UTC first-of-month). */
  month: Date;
  /** The current Budget Month: from here on, later assignments count. */
  current: Date;
  /** On-budget Inflow: Ready to Assign income by month. May run past
   * `month` (the Next-Month Warning reads one month further, #226); only
   * `month` and earlier are read here. */
  incomeByMonth: ByMonth;
  /** On-budget transfers from a card or line of credit into a cash account,
   * by month (ADR 0044). They add to Ready to Assign like income. */
  debtInflowByMonth?: ByMonth;
  /** Every ordinary category's assignments by month, through `month`. */
  assignedByMonth: MonthlyTotals;
  /** Everything assigned in months after `month`, across every category. */
  assignedAfter: number;
  /** Activity by month through `month`, per ordinary category plus one entry
   * for on-budget Uncategorized transactions, which can overspend too.
   * Ignored for the overspend total when `cashOverspentByMonth` is set. */
  activityByMonth: MonthlyTotals;
  /** Cash overspending per category per month (ADR 0010). When set, this
   * replaces the overspend rollForward would derive from activity, so
   * credit overspending never reaches Ready to Assign. */
  cashOverspentByMonth?: MonthlyTotals;
}

function sumWhere(byMonth: ByMonth | undefined, keep: (key: string) => boolean): number {
  let total = 0;
  for (const [key, amount] of byMonth ?? []) if (keep(key)) total += amount;
  return total;
}

/** This month's income and debt inflows, everything before it, and the
 * Breakdown's debt inflow line, left out when there's none (ADR 0044). */
function incomeFor(incomeByMonth: ByMonth, debtInflowByMonth: ByMonth | undefined, key: string) {
  const debtInflow = debtInflowByMonth?.get(key) ?? 0;
  return {
    inflow: incomeByMonth.get(key) ?? 0,
    debtInflow,
    incomeBefore: sumWhere(incomeByMonth, (k) => k < key) + sumWhere(debtInflowByMonth, (k) => k < key),
    debtInflowLine: debtInflow !== 0 ? { debtInflow } : {},
  };
}

/**
 * ADR 0009's Ready to Assign for a Budget Month, with its Breakdown:
 *
 *   own(M)   = income through M − overspending in every month before M
 *              − everything assigned through M
 *   RTA(M)   = own(M) − (M ≥ current ? everything assigned after M : 0)
 *
 * so the Breakdown's `leftOver` is own(M−1), and the lines add up exactly
 * to the total. A negative figure carries forward as-is, so later income
 * covers it first.
 */
export function readyToAssignFor({
  month,
  current,
  incomeByMonth,
  debtInflowByMonth,
  assignedByMonth,
  assignedAfter,
  activityByMonth,
  cashOverspentByMonth,
}: ReadyToAssignInput): ReadyToAssignBreakdown {
  const key = formatBudgetMonth(month);
  const lastKey = formatBudgetMonth(addMonths(month, -1));

  let overspentBefore = 0;
  let overspent = 0;
  if (cashOverspentByMonth) {
    for (const byMonth of cashOverspentByMonth.values()) {
      overspentBefore += sumWhere(byMonth, (k) => k < key);
      overspent += byMonth.get(lastKey) ?? 0;
    }
  } else {
    for (const id of new Set([...assignedByMonth.keys(), ...activityByMonth.keys()])) {
      const { overspentByMonth } = rollForward(assignedByMonth.get(id), activityByMonth.get(id), key);
      overspentBefore += sumWhere(overspentByMonth, () => true);
      overspent += overspentByMonth.get(lastKey) ?? 0;
    }
  }

  let assignedBefore = 0;
  let assigned = 0;
  for (const byMonth of assignedByMonth.values()) {
    assignedBefore += sumWhere(byMonth, (k) => k < key);
    assigned += byMonth.get(key) ?? 0;
  }

  const { inflow, debtInflow, incomeBefore, debtInflowLine } = incomeFor(incomeByMonth, debtInflowByMonth, key);
  // own(M−1): overspending at the end of M−1 only comes out in M.
  const leftOver = incomeBefore - (overspentBefore - overspent) - assignedBefore;
  const assignedFuture = month.getTime() >= current.getTime() ? assignedAfter : 0;
  const total = leftOver + inflow + debtInflow - overspent - assigned - assignedFuture;

  return {
    leftOver,
    inflow,
    ...debtInflowLine,
    overspent,
    assigned,
    assignedFuture,
    total,
    state: total > 0 ? "positive" : total < 0 ? "negative" : "zero",
  };
}

/**
 * How far next month's Ready to Assign would start below $0, plus the
 * cash-overspent categories that cause it (#226 / #183). `null` when the
 * warning stays hidden: past months, this month already negative, or next
 * month still ≥ $0.
 *
 *   nextMonthReadyToAssign = readyToAssign − cashOverspending + nextMonthIncome
 */
export interface NextMonthWarning {
  /** Next month's Ready to Assign, always negative when shown. */
  nextMonthReadyToAssign: number;
  /** This month's cash overspending (hidden + Uncategorized included). */
  cashOverspending: number;
  /** Cash-overspent categories, worst first, capped at `limit` with a remainder. */
  categories: NextMonthWarningCategory[];
  /** How many overspent categories sit past the list. */
  moreCount: number;
}

/** One cash-overspent category (or Uncategorized) listed in the warning. */
export interface NextMonthWarningCategory {
  /** Category id, or `null` for Uncategorized (no Move Money popover). */
  id: string | null;
  name: string;
  overspending: number;
}

/**
 * Whether to show the Next-Month Warning, and at what figure (#226). Pure:
 * the page already has this month's Ready to Assign, this month's cash
 * overspending and next month's Inflow: Ready to Assign income.
 */
export function nextMonthWarning({
  readyToAssign,
  cashOverspending,
  nextMonthIncome,
  isPast,
  categories,
  limit = 5,
}: {
  readyToAssign: number;
  cashOverspending: number;
  nextMonthIncome: number;
  isPast: boolean;
  categories: NextMonthWarningCategory[];
  limit?: number;
}): NextMonthWarning | null {
  if (isPast || readyToAssign < 0) return null;
  const nextMonthReadyToAssign = readyToAssign - cashOverspending + nextMonthIncome;
  if (nextMonthReadyToAssign >= 0) return null;
  const sorted = [...categories]
    .filter((c) => c.overspending > 0)
    .sort((a, b) => b.overspending - a.overspending);
  return {
    nextMonthReadyToAssign,
    cashOverspending,
    categories: sorted.slice(0, limit),
    moreCount: Math.max(0, sorted.length - limit),
  };
}

/**
 * Stands in for Ready to Assign as either side of a Move Money
 * (`transferAvailable`'s fromCategoryId/toCategoryId, #134). It's not a
 * category id, and it can never be one: ids are cuids.
 */
export const READY_TO_ASSIGN = "READY_TO_ASSIGN";

/** One category's change to its viewed month's `budgeted`, in milliunits. */
export interface MoveLeg {
  categoryId: string;
  delta: number;
}

/**
 * The `budgeted` changes a Move Money of `amount` makes. Ready to Assign
 * is derived, so a move to or from it changes only the other category:
 * moving from Ready to Assign assigns money (+amount), and moving to it
 * un-assigns money (−amount), even below 0. Throws for a move with the
 * same thing on both sides, Ready to Assign included.
 */
export function moveLegs(fromId: string, toId: string, amount: number): MoveLeg[] {
  if (fromId === toId) {
    throw new UserError(fromId === READY_TO_ASSIGN ? "moveMoneyReadyToAssignToItself" : "moveMoneySameCategory");
  }
  const legs: MoveLeg[] = [];
  if (fromId !== READY_TO_ASSIGN) legs.push({ categoryId: fromId, delta: -amount });
  if (toId !== READY_TO_ASSIGN) legs.push({ categoryId: toId, delta: amount });
  return legs;
}
