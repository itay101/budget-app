/**
 * Category Targets (ADR 0011): which target applies in a Budget Month, how
 * much it still needs, and the status the budget page shows. Pure and
 * Prisma-free so the rules are unit tested directly; getBudgetMonthRows
 * feeds it the stored rows and each category's carry-in and assignment.
 *
 * Amounts are milliunits (src/lib/money.ts). Months are Budget Months, the
 * UTC first of the month (src/lib/budgetMonth.ts).
 */

import { parseBudgetMonth, parseIsoDate } from "@/lib/budgetMonth";
import { ceilDiv, numberToMilliunits } from "@/lib/money";
import { UserError } from "@/lib/userError";

export type TargetKind = "SET_ASIDE" | "REFILL" | "BALANCE" | "PAY_OFF" | "NONE";
export type TargetCadence = "WEEKLY" | "MONTHLY" | "YEARLY" | "CUSTOM";

export interface Target {
  kind: TargetKind;
  /** Null for BALANCE and NONE. */
  cadence: TargetCadence | null;
  amount: number;
  /** WEEKLY: 0 = Sunday ... 6 = Saturday. */
  weekday: number | null;
  /** MONTHLY, optional. Only orders Auto-Assign and shows on screen. */
  dueDay: number | null;
  /** YEARLY: the due date, repeating yearly. CUSTOM: the first due date.
   * Dated BALANCE: the due month. */
  dueDate: Date | null;
  /** CUSTOM: months between due dates (every 2 years is 24), or null when
   * it doesn't repeat (ADR 0049). Left out by callers that predate it. */
  repeatMonths?: number | null;
  /** The month the stored row took effect. A custom target's first period
   * counts its Set aside money from here (ADR 0049). */
  startMonth?: Date;
}

export interface TargetRow extends Target {
  startMonth: Date;
}

/** Whether a row has the fields its kind and cadence need: a cadence for
 * Set aside and Refill, a weekday for weekly, a due date for yearly. The
 * actions (#170) only store complete rows; this keeps an incomplete one
 * from being read with a made-up default. */
function isComplete(target: Target): boolean {
  if (target.kind === "NONE" || target.kind === "BALANCE") return true;
  if (target.kind === "PAY_OFF") return target.dueDate !== null;
  if (target.cadence === "WEEKLY") return target.weekday !== null;
  if (target.cadence === "YEARLY" || target.cadence === "CUSTOM") return target.dueDate !== null;
  return target.cadence === "MONTHLY";
}

/** The latest row starting on or before `month`, or null when there is
 * none, that row is a NONE (the target was removed from then on), or it's
 * incomplete. */
export function effectiveTarget(rows: TargetRow[], month: Date): Target | null {
  let latest: TargetRow | null = null;
  for (const row of rows) {
    if (row.startMonth.getTime() > month.getTime()) continue;
    if (!latest || row.startMonth.getTime() > latest.startMonth.getTime()) latest = row;
  }
  if (!latest || latest.kind === "NONE" || !isComplete(latest)) return null;
  // A custom target that doesn't repeat asks for nothing after its due
  // month, like YNAB's, so there's no need to snooze or remove it.
  if (isOneTimeCustom(latest) && monthIndex(month) > monthIndex(latest.dueDate!)) return null;
  return latest;
}

/** A custom target with no repeat (ADR 0049). */
function isOneTimeCustom(target: Target): boolean {
  return target.cadence === "CUSTOM" && !target.repeatMonths;
}

export interface TargetFunding {
  /** Available carried in from last month: max(0, Available(M-1)). */
  carriedIn: number;
  /** Assigned in this month. */
  assigned: number;
  snoozed?: boolean;
  /** The category's assigned amount per Budget Month (`YYYY-MM`). Only a
   * yearly Set aside reads it, to count what was set aside this cycle. */
  assignedByMonth?: Map<string, number>;
  /** A Payment Category's card (ADR 0042): what it owes and the category's
   * Available. Only Pay off balance by date reads it. */
  card?: { owed: number; available: number };
  /** The month is after the current one. A Refill up to target asks for
   * its full amount there, because money left over doesn't count until
   * the month starts, as in YNAB (ADR 0048). */
  future?: boolean;
}

/** What a Refill up to target counts as already in the category: the
 * Available carried in, or nothing in a future month (ADR 0048). */
function refillCarriedIn(funding: Pick<TargetFunding, "carriedIn" | "future">): number {
  return funding.future ? 0 : funding.carriedIn;
}

export interface TargetNeed {
  /** This month's ask: the rule before assigned(M) is taken off. Cost to
   * Be Me sums these. */
  ask: number;
  /** Still to assign this month, ADR 0011's "Needed in month M". */
  needed: number;
  /** For yearly and balance targets: progress toward the whole amount. */
  goal?: { have: number; amount: number };
}

const CENT = 10; // milliunits

/** `milliunits` split over `months`, rounded up to the cent (ADR 0011).
 * Rounding the share up to the milliunit and then to the cent is the same
 * as one ceiling over cents, so a single integer division does both. */
function splitToCent(milliunits: number, months: number): number {
  return ceilDiv(milliunits, months * CENT) * CENT;
}

function monthIndex(date: Date): number {
  return date.getUTCFullYear() * 12 + date.getUTCMonth();
}

/** Months from `month` to `due`, counting both ends; at least 1, so a
 * passed due month asks for the whole remainder. */
function monthsLeft(month: Date, due: Date): number {
  return Math.max(1, monthIndex(due) - monthIndex(month) + 1);
}

function weekdaysInMonth(month: Date, weekday: number): number {
  const year = month.getUTCFullYear();
  const m = month.getUTCMonth();
  const days = new Date(Date.UTC(year, m + 1, 0)).getUTCDate();
  const firstWeekday = new Date(Date.UTC(year, m, 1)).getUTCDay();
  const firstMatch = 1 + ((weekday - firstWeekday + 7) % 7);
  return Math.floor((days - firstMatch) / 7) + 1;
}

/** The yearly due date's next occurrence in or after `month`: a new cycle
 * starts the month after it (ADR 0011). */
function nextYearlyDue(dueDate: Date, month: Date): Date {
  const due = new Date(Date.UTC(month.getUTCFullYear(), dueDate.getUTCMonth(), 1));
  return monthIndex(due) < monthIndex(month)
    ? new Date(Date.UTC(month.getUTCFullYear() + 1, dueDate.getUTCMonth(), 1))
    : due;
}

/** Have a balance of: a dated balance spreads what's missing over the
 * months left to its due month; an undated one asks for all of it. */
function balanceAsk(target: Target, remaining: number, month: Date): number {
  return target.dueDate ? splitToCent(remaining, monthsLeft(month, target.dueDate)) : remaining;
}

/** Yearly: what's still to fund this cycle, spread over the months left. */
function yearlyAsk(dueDate: Date, remaining: number, month: Date): number {
  return splitToCent(remaining, monthsLeft(month, nextYearlyDue(dueDate, month)));
}

function monthKey(index: number): string {
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

/** A yearly Set aside's progress: what was assigned this cycle before
 * `month`. The cycle runs from the month after the previous due month
 * through the next due month, so last cycle's money and this cycle's
 * spending don't count (ADR 0011 amendment). */
function setAsideThisCycle(dueDate: Date, month: Date, byMonth: Map<string, number> | undefined): number {
  const cycleStart = monthIndex(nextYearlyDue(dueDate, month)) - 11;
  let total = 0;
  for (let i = cycleStart; i < monthIndex(month); i++) total += byMonth?.get(monthKey(i)) ?? 0;
  return total;
}

/** A custom target's current period (ADR 0049): the due month it's
 * working toward in or after `month`, and the month its Set aside money
 * starts counting from. Due months are dueDate, then every repeatMonths
 * months after it. The first period runs from when the target started (or
 * one period before the first due month, if that's earlier); later ones
 * start the month after the previous due month. */
function customPeriod(target: Target & { dueDate: Date }, month: Date): { due: number; start: number } {
  const first = monthIndex(target.dueDate);
  const every = target.repeatMonths ?? 0;
  const now = monthIndex(month);
  const started = target.startMonth ? monthIndex(target.startMonth) : now;
  if (now <= first || every <= 0) {
    return { due: first, start: every > 0 ? Math.min(started, first - every + 1) : started };
  }
  const due = first + Math.ceil((now - first) / every) * every;
  return { due, start: due - every + 1 };
}

function assignedBetween(byMonth: Map<string, number> | undefined, from: number, to: number): number {
  let total = 0;
  for (let i = from; i < to; i++) total += byMonth?.get(monthKey(i)) ?? 0;
  return total;
}

function isCustom(target: Target): target is Target & { dueDate: Date } {
  return target.cadence === "CUSTOM" && target.dueDate !== null && target.kind !== "BALANCE";
}

/** A custom target's progress before this month's assignment: Set aside
 * counts this period's assignments, Refill (Fill up to) the balance. */
function customProgress(target: Target & { dueDate: Date }, funding: TargetFunding, month: Date): number {
  if (target.kind !== "SET_ASIDE") return refillCarriedIn(funding);
  return assignedBetween(funding.assignedByMonth, customPeriod(target, month).start, monthIndex(month));
}

/** A custom target's ask: what's still to fund this period, spread over
 * the months left to its due month. */
function customAsk(target: Target & { dueDate: Date }, funding: TargetFunding, month: Date): number {
  const remaining = Math.max(0, target.amount - customProgress(target, funding, month));
  return splitToCent(remaining, Math.max(1, customPeriod(target, month).due - monthIndex(month) + 1));
}

/** What a yearly target has toward its amount before this month's
 * assignment: Refill counts the balance; Set aside counts this cycle's
 * assignments. */
function yearlyProgress(target: Target & { dueDate: Date }, funding: TargetFunding, month: Date): number {
  return target.kind === "SET_ASIDE"
    ? setAsideThisCycle(target.dueDate, month, funding.assignedByMonth)
    : refillCarriedIn(funding);
}

/** A monthly or weekly target's amount for `month`: weekly counts how
 * many of its weekday the month has. */
export function recurringAmount(target: Target, month: Date): number {
  return target.cadence === "WEEKLY" ? target.amount * weekdaysInMonth(month, target.weekday ?? 0) : target.amount;
}

/** Monthly or weekly: the month's amount; a refill counts what was
 * carried in toward it, except in a future month. */
function recurringAsk(target: Target, funding: TargetFunding, month: Date): number {
  const amount = recurringAmount(target, month);
  return target.kind === "REFILL" ? Math.max(0, amount - refillCarriedIn(funding)) : amount;
}

function isYearly(target: Target): target is Target & { dueDate: Date } {
  return target.cadence === "YEARLY" && target.dueDate !== null && target.kind !== "BALANCE";
}

/** Pay off balance by date (ADR 0043): what the card owes beyond the money
 * there before this month's assignment, spread over the months left to the
 * due month. Nothing without a card balance (a past month). */
function payOffAsk(target: Target, funding: TargetFunding, month: Date): number {
  if (!funding.card || !target.dueDate) return 0;
  const remaining = Math.max(0, funding.card.owed - (funding.card.available - funding.assigned));
  return splitToCent(remaining, monthsLeft(month, target.dueDate));
}

/** This month's ask for a target, by ADR 0011's table, floored at 0. */
function askFor(target: Target, funding: TargetFunding, month: Date): number {
  if (target.kind === "NONE") return 0;
  if (target.kind === "PAY_OFF") return payOffAsk(target, funding, month);
  if (target.kind === "BALANCE") return balanceAsk(target, Math.max(0, target.amount - funding.carriedIn), month);
  if (isCustom(target)) return customAsk(target, funding, month);
  if (isYearly(target)) {
    const remaining = Math.max(0, target.amount - yearlyProgress(target, funding, month));
    return yearlyAsk(target.dueDate, remaining, month);
  }
  return recurringAsk(target, funding, month);
}

/** What a target asks for and still needs in `month`. A snoozed target
 * needs nothing, but keeps its ask for Cost to Be Me. */
export function needFor(target: Target, funding: TargetFunding, month: Date): TargetNeed {
  const ask = askFor(target, funding, month);
  const needed = funding.snoozed ? 0 : Math.max(0, ask - funding.assigned);
  return { ask, needed, ...goalFor(target, funding, month) };
}

/** Yearly and balance targets also report progress toward the whole
 * amount: the balance, or for a yearly Set aside this cycle's assignments,
 * plus this month's. */
function goalFor(target: Target, funding: TargetFunding, month: Date): Pick<TargetNeed, "goal"> {
  if (isCustom(target)) {
    return { goal: { have: customProgress(target, funding, month) + funding.assigned, amount: target.amount } };
  }
  if (isYearly(target)) {
    return { goal: { have: yearlyProgress(target, funding, month) + funding.assigned, amount: target.amount } };
  }
  if (target.kind === "BALANCE") {
    return { goal: { have: funding.carriedIn + funding.assigned, amount: target.amount } };
  }
  if (target.kind === "PAY_OFF" && funding.card) {
    return { goal: { have: Math.max(0, funding.card.available), amount: funding.card.owed } };
  }
  return {};
}

export type TargetStatus =
  | "funded"
  | "overfunded"
  | "on_track"
  | "underfunded"
  | "overspent"
  | "credit_overspent"
  | "snoozed"
  | "none";

/** The status shown on a category row (#148). Overspending wins over any
 * target state. Cash overspending stays red; credit overspending is its
 * own amber status (ADR 0010). When a month has both, cash wins. A need
 * without a target is a Payment Category's card balance (ADR 0042). */
export function targetStatus(
  target: Target | null,
  need: TargetNeed | null,
  funding: TargetFunding & { available: number; cashOverspending?: number; creditOverspending?: number },
): TargetStatus {
  const credit = funding.creditOverspending ?? 0;
  const cash = funding.cashOverspending ?? Math.max(0, -funding.available - credit);
  if (cash > 0) return "overspent";
  if (credit > 0) return "credit_overspent";
  if (funding.available < 0) return "overspent";
  if (!need) return "none";
  if (funding.snoozed) return "snoozed";
  if (need.needed > 0) return "underfunded";
  // A Payment Category with no target still needs what its card owes
  // (ADR 0042); once that's covered it's funded, never overfunded.
  if (!target) return "funded";
  if (funding.assigned > need.ask || (need.goal && need.goal.have > need.goal.amount)) return "overfunded";
  if (need.goal && need.goal.have < need.goal.amount) return "on_track";
  return "funded";
}

export interface PlanTotals {
  /** What targets still need this month, hidden categories included, and
   * what cards owe beyond their Payment Categories (ADR 0042). */
  needed: number;
  /** Cash overspending to cover this month. */
  overspending: number;
  /** Plan-level Underfunded (ADR 0011): needed plus overspending. */
  underfunded: number;
  /** Sum of monthly asks; undated balances left out, snoozed kept. */
  costToBeMe: number;
}

export function planTotals(
  rows: { target: Target | null; need: TargetNeed | null; available: number; overspending?: number }[],
): PlanTotals {
  const totals = { needed: 0, overspending: 0, costToBeMe: 0 };
  for (const row of rows) {
    // `overspending` is the cash shortfall. Credit overspending leaves
    // Available negative without adding to the cash to cover (ADR 0010).
    totals.overspending += row.overspending ?? Math.max(0, -row.available);
    if (!row.need) continue;
    totals.needed += row.need.needed;
    // A Payment Category with no target needs its card balance (ADR 0042),
    // but Cost to Be Me counts only targets, as in YNAB.
    if (!row.target) continue;
    const undatedBalance = row.target.kind === "BALANCE" && !row.target.dueDate;
    if (!undatedBalance) totals.costToBeMe += row.need.ask;
  }
  return { ...totals, underfunded: totals.needed + totals.overspending };
}

export type QuickFilter = "all" | "snoozed" | "underfunded" | "overfunded" | "available";

/** The budget page's quick filters (#148). All is the normal budget with
 * hidden categories left out; every other filter includes hidden ones.
 * Snoozed reads the snooze itself, since an overspent row's status is
 * "overspent" whether or not it's snoozed. */
export function matchesQuickFilter(
  filter: QuickFilter,
  row: { hidden: boolean; available: number; status: TargetStatus; needed: number; snoozed: boolean },
): boolean {
  switch (filter) {
    case "all":
      return !row.hidden;
    case "snoozed":
      return row.snoozed;
    case "underfunded":
      return row.needed > 0;
    case "overfunded":
      return row.status === "overfunded";
    case "available":
      return row.available > 0;
  }
}

/** A target form's fields, as strings straight from FormData. */
export type TargetInput = Partial<
  Record<
    "kind" | "cadence" | "amount" | "weekday" | "dueDay" | "dueDate" | "dated" | "dueMonth" | "repeatEvery" | "repeatUnit",
    string
  >
>;

const INPUT_KINDS: readonly TargetKind[] = ["SET_ASIDE", "REFILL", "BALANCE", "PAY_OFF"];
const CADENCES: readonly TargetCadence[] = ["WEEKLY", "MONTHLY", "YEARLY", "CUSTOM"];
/** A custom target repeats every 1 to 12 months or years (ADR 0049). */
const MAX_REPEAT_EVERY = 12;
/** CategoryTarget.amount is a Postgres Int. */
const MAX_AMOUNT = 2_147_483_647;

/** An integer in [min, max] parsed from `input`, or null when it's
 * missing, not an integer or out of range. */
function intInRange(input: string | undefined, min: number, max: number): number | null {
  if (!input || !/^\d+$/.test(input.trim())) return null;
  const value = Number(input);
  return value >= min && value <= max ? value : null;
}

/**
 * Validates a target form (#170) into a complete Target, or throws with a
 * message for the user. The stored rows are trusted on read, so this is
 * where incomplete targets are kept out: weekly needs a weekday (0-6),
 * yearly a due date, a dated balance a due month; a monthly due day is
 * optional (1-31, clamped to the month's last day when shown). Fields the
 * kind and cadence don't use are dropped. NONE isn't a choice here:
 * removing a target writes it.
 */
export function parseTargetInput(input: TargetInput): Target {
  const kind = INPUT_KINDS.find((k) => k === input.kind);
  if (!kind) throw new UserError("chooseTargetType");
  if (kind === "PAY_OFF") return payOffTarget(input);

  const amount = numberToMilliunits(Number(input.amount));
  if (!Number.isFinite(amount)) throw new UserError("enterTargetAmount");
  if (amount <= 0) throw new UserError("targetAmountPositive");
  if (amount > MAX_AMOUNT) throw new UserError("targetAmountTooLarge");

  return {
    kind,
    amount,
    cadence: null,
    weekday: null,
    dueDay: null,
    dueDate: null,
    ...(kind === "BALANCE" ? balanceFields(input) : cadenceFields(input)),
  };
}

type ScheduleFields = Partial<Pick<Target, "cadence" | "weekday" | "dueDay" | "dueDate" | "repeatMonths">>;

/** Pay off balance by date (ADR 0043): only a due month; the amount comes
 * from what the card owes. */
function payOffTarget(input: TargetInput): Target {
  const dueMonth = parseBudgetMonth(input.dueMonth ?? "");
  if (!dueMonth) throw new UserError("payOffNeedsMonth");
  return { kind: "PAY_OFF", amount: 0, cadence: null, weekday: null, dueDay: null, dueDate: dueMonth };
}

/** Which targets a category may have: a Payment Category takes YNAB's two
 * card targets (ADR 0043), Pay specific amount monthly (a monthly Set
 * aside) and Pay off balance by date; any other category takes every kind
 * but Pay off. */
export function assertTargetFitsCategory(target: Target, payment: boolean): void {
  const cardTarget = target.kind === "PAY_OFF" || (target.kind === "SET_ASIDE" && target.cadence === "MONTHLY");
  if (payment ? !cardTarget : target.kind === "PAY_OFF") throw new UserError("targetKindNotForCategory");
}

/** Have a balance of: undated, or dated with a due month. `dated` is
 * "true", or "on" from a checkbox with no value. */
function balanceFields(input: TargetInput): ScheduleFields {
  if (input.dated !== "true" && input.dated !== "on") return {};
  const dueMonth = parseBudgetMonth(input.dueMonth ?? "");
  if (!dueMonth) throw new UserError("datedTargetNeedsMonth");
  return { dueDate: dueMonth };
}

/** Set aside and Refill up to: a cadence and the date field it needs. */
function cadenceFields(input: TargetInput): ScheduleFields {
  const cadence = CADENCES.find((c) => c === input.cadence);
  if (!cadence) throw new UserError("chooseTargetCadence");

  switch (cadence) {
    case "WEEKLY": {
      const weekday = intInRange(input.weekday, 0, 6);
      if (weekday === null) throw new UserError("weeklyTargetNeedsWeekday");
      return { cadence, weekday };
    }
    case "MONTHLY": {
      if (!input.dueDay) return { cadence };
      const dueDay = intInRange(input.dueDay, 1, 31);
      if (dueDay === null) throw new UserError("dueDayRange");
      return { cadence, dueDay };
    }
    case "YEARLY": {
      const dueDate = parseIsoDate(input.dueDate);
      if (!dueDate) throw new UserError("yearlyTargetNeedsDate");
      return { cadence, dueDate };
    }
    case "CUSTOM": {
      const dueDate = parseIsoDate(input.dueDate);
      if (!dueDate) throw new UserError("customTargetNeedsDate");
      return { cadence, dueDate, repeatMonths: repeatMonthsFrom(input) };
    }
  }
}

/** A custom target's repeat, in months: none when repeatEvery is empty,
 * otherwise every 1-12 months or years (ADR 0049). */
function repeatMonthsFrom(input: TargetInput): number | null {
  if (!input.repeatEvery) return null;
  const every = intInRange(input.repeatEvery, 1, MAX_REPEAT_EVERY);
  if (every === null) throw new UserError("repeatEveryRange");
  if (input.repeatUnit === "YEARS") return every * 12;
  if (input.repeatUnit === "MONTHS") return every;
  throw new UserError("chooseRepeatUnit");
}

function isoDay(year: number, month: number, day: number): string {
  return new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);
}

/** `day` of a month, or the month's last day when it's shorter: a due date
 * of 29 February is the 28th in a non-leap year. */
function clampedIsoDay(year: number, month: number, day: number): string {
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return isoDay(year, month, Math.min(day, lastDay));
}

/**
 * When a target is next due on or after the start of `month`, as
 * `YYYY-MM-DD`, or null when it has no due date: no target, a monthly one
 * without a due day, or an undated balance. Orders Auto-Assign when Ready
 * to Assign runs short (#147), soonest due first and undated last, and
 * dates a yearly or custom target's due label.
 */
export function nextDue(target: Target | null, month: Date): string | null {
  if (!target || target.kind === "NONE") return null;
  const year = month.getUTCFullYear();
  const m = month.getUTCMonth();
  if (target.kind === "BALANCE" || target.kind === "PAY_OFF") {
    return target.dueDate ? target.dueDate.toISOString().slice(0, 10) : null;
  }
  if (isCustom(target)) {
    const due = customPeriod(target, month).due;
    return clampedIsoDay(Math.floor(due / 12), due % 12, target.dueDate.getUTCDate());
  }
  if (target.cadence === "YEARLY" && target.dueDate) {
    const due = nextYearlyDue(target.dueDate, month);
    return clampedIsoDay(due.getUTCFullYear(), due.getUTCMonth(), target.dueDate.getUTCDate());
  }
  if (target.cadence === "WEEKLY" && target.weekday !== null) {
    const firstWeekday = new Date(Date.UTC(year, m, 1)).getUTCDay();
    return isoDay(year, m, 1 + ((target.weekday - firstWeekday + 7) % 7));
  }
  if (target.cadence === "MONTHLY" && target.dueDay !== null) {
    return clampedIsoDay(year, m, target.dueDay);
  }
  return null;
}

/**
 * How far a Target is overfunded this month, for Auto-Assign's Reduce
 * Overfunding (#147): a Refill (monthly or weekly) or undated balance
 * counts what's funded (carried in plus assigned) over its amount; Set
 * aside, yearly and dated targets count Assigned over this month's ask.
 * In a future month a Refill counts only what's assigned (ADR 0048).
 * 0 without a target or when nothing is over.
 */
export function overfundedBy(
  target: Target | null,
  need: TargetNeed | null,
  funding: { carriedIn: number; assigned: number; future?: boolean },
  month: Date,
): number {
  if (!target || !need || target.kind === "NONE") return 0;
  const refill = target.kind === "REFILL" && target.cadence !== "YEARLY" && target.cadence !== "CUSTOM";
  const undatedBalance = target.kind === "BALANCE" && !target.dueDate;
  if (refill || undatedBalance) {
    const amount = refill ? recurringAmount(target, month) : target.amount;
    const carriedIn = refill ? refillCarriedIn(funding) : funding.carriedIn;
    return Math.max(0, carriedIn + funding.assigned - amount);
  }
  return Math.max(0, funding.assigned - need.ask);
}
