import type { Target } from "./targets";
import type { SpendingGroupId } from "./spendingGroups";
import type { GroupSpend } from "./statementSpending";

/**
 * The target the Statement Tool suggests for a spending group (#344, plan
 * #336, docs/adr/0031), following ADR 0011's kinds. Amounts are milliunits,
 * rounded up to a whole unit of the currency so a target reads cleanly.
 */

const UNIT = 1000;

/** `amount` rounded up to the next whole currency unit. */
export function roundUpToUnit(amount: number): number {
  return Math.ceil(amount / UNIT) * UNIT;
}

/** How many months had any spending in the group. */
function monthsSeen(spend: Pick<GroupSpend, "byMonth">): number {
  return Object.values(spend.byMonth).filter((amount) => amount > 0).length;
}

/**
 * A cost seen in only one or two of the statement's months is rare: it
 * gets a yearly target (YNAB's For Later). Seen in every month of a short
 * statement, it's regular however few months that is.
 */
export function isRareCost(spend: Pick<GroupSpend, "byMonth">, months: number): boolean {
  const seen = monthsSeen(spend);
  return seen <= 2 && seen < months;
}

/**
 * The next time `date`'s month and day come round on or after `today`, as
 * a UTC midnight. A 29 February falls back to the 28th in a shorter year.
 */
export function nextYearlyDate(date: string, today: Date): Date {
  const [, month, day] = date.split("-").map(Number);
  const on = (year: number) => {
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return new Date(Date.UTC(year, month - 1, Math.min(day, lastDay)));
  };
  const todayUTC = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const thisYear = on(today.getUTCFullYear());
  return thisYear.getTime() >= todayUTC ? thisYear : on(today.getUTCFullYear() + 1);
}

const NO_SCHEDULE = { weekday: null, dueDay: null } as const;

/**
 * A regular cost gets a monthly Set aside of its average over the
 * statement's months. A rare one gets a yearly Set aside of what it came
 * to, due on the date of its biggest charge, next time round.
 */
export function suggestedTarget(spend: GroupSpend, months: number, today: Date): Target {
  if (isRareCost(spend, months)) {
    return {
      kind: "SET_ASIDE",
      cadence: "YEARLY",
      amount: roundUpToUnit(spend.total),
      dueDate: nextYearlyDate(spend.largest.date, today),
      ...NO_SCHEDULE,
    };
  }
  return {
    kind: "SET_ASIDE",
    cadence: "MONTHLY",
    amount: roundUpToUnit(spend.total / Math.max(1, months)),
    dueDate: null,
    ...NO_SCHEDULE,
  };
}

/** What a target asks for a month: a yearly one spread over 12 months, a balance nothing. */
export function monthlyShare(target: Target): number {
  if (target.cadence === "MONTHLY") return target.amount;
  if (target.cadence === "YEARLY") return Math.ceil(target.amount / 12);
  return 0;
}

/**
 * The spending groups that are wants, not essentials: what the targets
 * trim when more goes out of the bank account than comes in (#379, ADR
 * 0041). Rent, bills, food, transport, health and the rest stay as spent.
 */
export const WANT_GROUPS: ReadonlySet<SpendingGroupId> = new Set<SpendingGroupId>([
  "dining",
  "shopping",
  "subscriptions",
  "leisure",
  "travel",
  "gifts",
]);

/** The most a want's target is trimmed: a cut small enough to keep. */
const MAX_WANT_TRIM = 0.2;

/**
 * The share each want's target is trimmed by: enough to close the monthly
 * `shortfall` if the wants can, at most MAX_WANT_TRIM. What that leaves
 * open, the Pay off a debt goal covers over time. 0 with no shortfall.
 */
export function wantsTrim(shortfall: number, wantsMonthly: number): number {
  if (shortfall <= 0 || wantsMonthly <= 0) return 0;
  return Math.min(MAX_WANT_TRIM, shortfall / wantsMonthly);
}

/** `target` with its amount trimmed by `share`, rounded up to a whole unit. */
export function trimmedTarget(target: Target, share: number): Target {
  return share > 0 ? { ...target, amount: roundUpToUnit(target.amount * (1 - share)) } : target;
}
