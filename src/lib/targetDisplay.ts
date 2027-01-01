/**
 * How the budget page shows Category Targets (#171, variant C of #148):
 * the target described in words, its due label, the progress bar and its
 * caption, an overspent bar's excess, and the quick filters' counts. Pure
 * and Prisma-free like src/lib/targets.ts, whose rules it reads.
 *
 * Amounts are milliunits; `fmt` turns one into display text, so this
 * module doesn't pick a currency. Words come from the caller's
 * "budget.target" translator and dates from its Intl locale (#199), so
 * this module doesn't pick a language either.
 */

import type { useTranslations } from "next-intl";

import { addMonths, monthLabel, parseBudgetMonth } from "@/lib/budgetMonth";
import {
  matchesQuickFilter,
  nextDue,
  recurringAmount,
  type QuickFilter,
  type Target,
  type TargetNeed,
  type TargetStatus,
} from "@/lib/targets";

type Fmt = (milliunits: number) => string;

/** The "budget.target" messages, from useTranslations or getTranslations. */
export type TargetT = ReturnType<typeof useTranslations<"budget.target">>;

/** How target text is worded: the translator and the Intl locale
 * ("en-US", "he-IL") dates are formatted in. */
export interface TargetText {
  t: TargetT;
  intlLocale: string;
}

/** The seven weekday names, Sunday first, in `intlLocale`. */
export function weekdayNames(intlLocale: string): string[] {
  const format = new Intl.DateTimeFormat(intlLocale, { weekday: "long", timeZone: "UTC" });
  // 1 January 2023 was a Sunday.
  return Array.from({ length: 7 }, (_, i) => format.format(new Date(Date.UTC(2023, 0, 1 + i))));
}

function daysInMonth(month: Date): number {
  return new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0)).getUTCDate();
}

/** "Mar 15, 2027". */
function shortDate(date: Date, intlLocale: string): string {
  return date.toLocaleString(intlLocale, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/** "Mar 15", for a yearly due date that repeats. */
function dayAndMonth(date: Date, intlLocale: string): string {
  return date.toLocaleString(intlLocale, { day: "numeric", month: "short", timeZone: "UTC" });
}

/** A yearly target's next due date in or after `month`, its day clamped
 * to that month's last day (29 Feb in a non-leap year is the 28th). */
function nextYearlyDueDate(dueDate: Date, month: Date): Date {
  const year =
    dueDate.getUTCMonth() < month.getUTCMonth() ? month.getUTCFullYear() + 1 : month.getUTCFullYear();
  const dueMonth = new Date(Date.UTC(year, dueDate.getUTCMonth(), 1));
  return new Date(Date.UTC(year, dueDate.getUTCMonth(), Math.min(dueDate.getUTCDate(), daysInMonth(dueMonth))));
}

/** The target in words, for the editor's history and its "earlier months
 * keep" note: "Set aside $400 each month, by the 15th". */
export function describeTarget(target: Target | null, fmt: Fmt, { t, intlLocale }: TargetText): string {
  if (!target || target.kind === "NONE") return t("describe.none");
  if (target.kind === "PAY_OFF") {
    return t("describe.payOff", { month: target.dueDate ? monthLabel(target.dueDate, "long", intlLocale) : "" });
  }
  const amount = fmt(target.amount);
  if (target.kind === "BALANCE") {
    return target.dueDate
      ? t("describe.balanceBy", { amount, month: monthLabel(target.dueDate, "long", intlLocale) })
      : t("describe.balance", { amount });
  }
  const kind = target.kind === "SET_ASIDE" ? "setAside" : "refill";
  switch (target.cadence) {
    case "WEEKLY":
      return t("describe.weekly", { kind, amount, weekday: weekdayNames(intlLocale)[target.weekday ?? 0] });
    case "YEARLY":
      return target.dueDate
        ? t("describe.yearly", { kind, amount, due: dayAndMonth(target.dueDate, intlLocale) })
        : t("describe.yearlyNoDate", { kind, amount });
    case "CUSTOM":
      return describeCustom(target, kind, amount, { t, intlLocale });
    default:
      if (target.dueDay === LAST_DAY) return t("describe.monthlyLastDay", { kind, amount });
      return target.dueDay
        ? t("describe.monthlyBy", { kind, amount, day: target.dueDay })
        : t("describe.monthly", { kind, amount });
  }
}

/** A monthly due day that means the month's last day (the editor's "Last
 * day of the month"). */
const LAST_DAY = 31;

/** "Set aside $300 every 6 months, first due Mar 15, 2027", or "Fill up
 * to $300 by Mar 15, 2027" for one that doesn't repeat (ADR 0049). */
function describeCustom(target: Target, kind: "setAside" | "refill", amount: string, { t, intlLocale }: TargetText): string {
  const due = target.dueDate ? shortDate(target.dueDate, intlLocale) : "";
  const every = target.repeatMonths ?? 0;
  if (every <= 0) return t("describe.customOnce", { kind, amount, due });
  return every % 12 === 0
    ? t("describe.customYears", { kind, amount, due, every: every / 12 })
    : t("describe.customMonths", { kind, amount, due, every });
}

/** When the target is due, as the bar's caption shows it in `month`. A
 * monthly due day is clamped to the month's last day. */
export function dueLabel(target: Target, month: Date, { t, intlLocale }: TargetText): string {
  if (target.kind === "BALANCE" || target.kind === "PAY_OFF") {
    return target.dueDate ? t("due.byMonth", { month: monthLabel(target.dueDate, "short", intlLocale) }) : t("due.noDate");
  }
  switch (target.cadence) {
    case "WEEKLY":
      return t("due.weekly", { weekday: weekdayNames(intlLocale)[target.weekday ?? 0] });
    case "YEARLY":
      return target.dueDate ? t("due.yearly", { date: shortDate(nextYearlyDueDate(target.dueDate, month), intlLocale) }) : "";
    case "CUSTOM": {
      const due = nextDue(target, month);
      return due ? t("due.yearly", { date: shortDate(new Date(`${due}T00:00:00Z`), intlLocale) }) : "";
    }
    default:
      if (target.dueDay === LAST_DAY) return t("due.lastDay");
      return target.dueDay ? t("due.byDay", { day: Math.min(target.dueDay, daysInMonth(month)) }) : t("due.thisMonth");
  }
}

/** The numbers a row's target cell reads. */
export interface TargetRowNumbers {
  target: Target | null;
  need: TargetNeed | null;
  carriedIn: number;
  /** Assigned this month. */
  budgeted: number;
  available: number;
}

export interface TargetProgress {
  have: number;
  of: number;
  /** 0..1, for the bar's fill. */
  fraction: number;
}

/**
 * This month's progress, for the bar and its "$250 of $400" caption:
 * - monthly or weekly Set aside: assigned of the month's amount
 * - monthly or weekly Refill, and an undated balance: carry-in plus
<<<<<<< HEAD
 *   assigned of the amount
 * - yearly, custom and dated balance: assigned of this month's ask, or the whole
=======
 *   assigned of the amount (a Refill in a future month: assigned only)
 * - yearly and dated balance: assigned of this month's ask, or the whole
>>>>>>> claude/refill-asks-full-amount-in-future-months
 *   target's progress once this month asks for nothing
 * - a Payment Category with no target: Available of what the card owes
 */
export function targetProgress(row: TargetRowNumbers, month: Date): TargetProgress | null {
  const { target, need } = row;
  // A Payment Category with no target: its Available of what the card owes (ADR 0042).
  if (!target && need?.goal) return progressOf(need.goal.have, need.goal.amount);
  if (!target || !need || target.kind === "NONE") return null;
  const funded = row.carriedIn + row.budgeted;

  let have: number;
  let of: number;
  if (target.kind === "BALANCE" && !target.dueDate) {
    [have, of] = [funded, target.amount];
  } else if (
    target.kind === "BALANCE" ||
    target.kind === "PAY_OFF" ||
    target.cadence === "YEARLY" ||
    target.cadence === "CUSTOM"
  ) {
    [have, of] = need.ask > 0 || !need.goal ? [row.budgeted, need.ask] : [need.goal.have, need.goal.amount];
  } else {
    const amount = recurringAmount(target, month);
    // A Refill counts what's carried in, unless its ask is the whole amount
    // (nothing carried in, or a future month, ADR 0048).
    const countsCarryIn = target.kind === "REFILL" && need.ask < amount;
    [have, of] = [countsCarryIn ? funded : row.budgeted, amount];
  }
  return progressOf(have, of);
}

function progressOf(have: number, of: number): TargetProgress {
  return { have, of, fraction: of > 0 ? Math.min(1, Math.max(0, have / of)) : 1 };
}

export interface OverspendBar {
  /** Where the 100% tick sits, as a percentage of the bar. */
  coveredPct: number;
  /** "+$150 · 125%", or just "+$150" when nothing covered it. */
  excessLabel: string;
}

/**
 * An overspent row's bar (#148): scaled to what was spent, with 100% at
 * what covered it (carry-in plus assigned) and the excess past it.
 * Null unless Available is below 0.
 */
export function overspendBar(row: Pick<TargetRowNumbers, "carriedIn" | "budgeted" | "available">, fmt: Fmt): OverspendBar | null {
  if (row.available >= 0) return null;
  const covered = Math.max(0, row.carriedIn + row.budgeted);
  const spent = covered - row.available;
  const pct = covered > 0 ? ` · ${Math.round((spent * 100) / covered)}%` : "";
  return { coveredPct: (covered * 100) / spent, excessLabel: `+${fmt(-row.available)}${pct}` };
}

/** What the quick filters and the banner read off each row. */
export interface FilterableRow {
  hidden: boolean;
  available: number;
  status: TargetStatus;
  need: TargetNeed | null;
  snoozed: boolean;
}

export const QUICK_FILTERS: { key: QuickFilter }[] = [
  { key: "all" },
  { key: "snoozed" },
  { key: "underfunded" },
  { key: "overfunded" },
  { key: "available" },
];

/** `?filter=` → a quick filter; anything else is All. */
export function parseQuickFilter(input: string | string[] | undefined): QuickFilter {
  return QUICK_FILTERS.find((f) => f.key === input)?.key ?? "all";
}

function matches(filter: QuickFilter, row: FilterableRow): boolean {
  return matchesQuickFilter(filter, { ...row, needed: row.need?.needed ?? 0 });
}

/** The rows a quick filter shows, in order. */
export function filterRows<R extends FilterableRow>(filter: QuickFilter, rows: R[]): R[] {
  return rows.filter((row) => matches(filter, row));
}

/** Each quick filter's count: how many rows it shows. */
export function quickFilterCounts(rows: FilterableRow[]): Record<QuickFilter, number> {
  const counts = { all: 0, snoozed: 0, underfunded: 0, overfunded: 0, available: 0 };
  for (const row of rows) {
    for (const { key } of QUICK_FILTERS) if (matches(key, row)) counts[key]++;
  }
  return counts;
}

/** What a set of rows still needs this month: a group header's "$X needed". */
export function totalNeeded(rows: Pick<FilterableRow, "need">[]): number {
  return rows.reduce((sum, row) => sum + (row.need?.needed ?? 0), 0);
}

/** One stored target row, as the editor's history shows it (#171). */
export interface TargetHistoryEntry {
  /** The Budget Month the row applies from, `YYYY-MM`. */
  startMonth: string;
  /** Null for a NONE row: the target was removed from then on. */
  target: Target | null;
}

/** The target in effect in a month (`YYYY-MM`) by the history, newest
 * first: what "<month> and earlier keep" refers to. */
export function targetAsOf(history: TargetHistoryEntry[], monthKey: string): Target | null {
  return history.find((entry) => entry.startMonth <= monthKey)?.target ?? null;
}

/** The first change after a month (`YYYY-MM`), if the history has one: a
 * save in that month only lasts until then. */
export function nextChangeAfter(history: TargetHistoryEntry[], monthKey: string): TargetHistoryEntry | null {
  return [...history].reverse().find((entry) => entry.startMonth > monthKey) ?? null;
}

/** "October 2026" for `2026-10`. */
export function labelOf(monthKey: string, intlLocale: string = "en-US"): string {
  const month = parseBudgetMonth(monthKey);
  return month ? monthLabel(month, "long", intlLocale) : monthKey;
}

/** Each history row with the months it covered: "June 2026 – September
 * 2026", or "October 2026 onwards" for the newest. */
export function historyRanges(
  history: TargetHistoryEntry[],
  { t, intlLocale }: TargetText,
): (TargetHistoryEntry & { range: string })[] {
  return history.map((entry, i) => {
    const next = i > 0 ? parseBudgetMonth(history[i - 1].startMonth) : null;
    const from = labelOf(entry.startMonth, intlLocale);
    const range = next
      ? t("history.range", { from, to: monthLabel(addMonths(next, -1), "long", intlLocale) })
      : t("history.onwards", { from });
    return { ...entry, range };
  });
}

/**
 * What the budget table shows under a quick filter (#171). All is the
 * groups as they are, with hidden categories in their own section after
 * them. Every other filter lists each group's matching categories, its
 * hidden ones included after the rest, drops groups with no match, and
 * has no Hidden section. `emptyMessage` says which message the page shows
 * when nothing does: "noGroups" or "noMatches".
 */
export function budgetTable<G extends { id: string; categories: FilterableRow[] }, H extends G["categories"][number] & { groupId: string }>(
  filter: QuickFilter,
  groups: G[],
  hidden: H[],
): { groups: G[]; hiddenSection: H[]; emptyMessage: "noGroups" | "noMatches" | null } {
  if (filter === "all") {
    return {
      groups,
      hiddenSection: hidden,
      emptyMessage: groups.length === 0 ? "noGroups" : null,
    };
  }
  const shown = groups
    .map((group) => ({
      ...group,
      categories: filterRows(filter, [...group.categories, ...hidden.filter((row) => row.groupId === group.id)]),
    }))
    .filter((group) => group.categories.length > 0);
  return {
    groups: shown,
    hiddenSection: [],
    emptyMessage: shown.length === 0 ? "noMatches" : null,
  };
}

/**
 * Whether the budget has no categories of its own, as after a blank start
 * (#371, ADR 0040): nothing under All but the locked Credit Card Payments
 * group, and nothing hidden. The budget page then offers the template
 * gallery in place of the table's empty line.
 */
export function hasNoOwnCategories(
  filter: QuickFilter,
  groups: readonly { locked: boolean }[],
  hidden: readonly unknown[],
): boolean {
  return filter === "all" && hidden.length === 0 && groups.every((group) => group.locked);
}
