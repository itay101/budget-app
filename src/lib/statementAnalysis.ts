import { isSpendingGroupId, type SpendingGroupId } from "./spendingGroups";
import { GOAL_KINDS, MAX_GOALS, MAX_GOAL_NAME_LENGTH, type GoalDraft, type GoalKind } from "./statementGoals";
import type { CashFlow } from "./statementCashFlow";
import type { PayeeSpend } from "./statementSpending";

/**
 * The Statement Tool's saved analysis (ADR 0032): what's kept in the Budget
 * so its users can pick up where they left off, on any device. Derived
 * figures only, from the spending step on: payee names and their groups,
 * what each came to by month, and the goals as typed. Never a statement
 * file or row. Amounts are milliunits.
 */

export type SavedStep = "spending" | "goals" | "review";

export type SavedAnalysis = {
  version: 1;
  step: SavedStep;
  months: number;
  payees: PayeeSpend[];
  groups: Record<string, SpendingGroupId>;
  /** Whether the payee names were already sorted by the app's AI, so they aren't sent again. */
  sorted: boolean;
  goals: GoalDraft[];
  /** The bank account's average month (#379); missing on an analysis saved before it. */
  cashFlow?: CashFlow;
  /** Set once the plan was added to the budget (#382); a later save from the tool drops it, reopening the analysis. */
  applied?: true;
};

/** The most payees an analysis keeps. */
export const MAX_SAVED_PAYEES = 1000;

/** A payee name's longest length, as kept. */
const MAX_NAME_LENGTH = 200;

/** The most months a payee's totals cover. */
const MAX_MONTHS = 36;

const STEPS: readonly SavedStep[] = ["spending", "goals", "review"];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isAmount = (value: unknown, min = 0): value is number =>
  Number.isSafeInteger(value) && (value as number) >= min;

const isText = (value: unknown, max: number): value is string => typeof value === "string" && value.length <= max;

function readByMonth(value: unknown): Record<string, number> | null {
  if (!isRecord(value)) return null;
  const entries = Object.entries(value);
  if (entries.length > MAX_MONTHS) return null;
  const valid = entries.every(([month, amount]) => /^\d{4}-\d{2}$/.test(month) && isAmount(amount, Number.MIN_SAFE_INTEGER));
  return valid ? (value as Record<string, number>) : null;
}

const isDay = (value: unknown): value is string => isText(value, 10) && /^\d{4}-\d{2}-\d{2}$/.test(value);

function readLargest(value: unknown): PayeeSpend["largest"] | null {
  return isRecord(value) && isDay(value.date) && isAmount(value.amount) ? { date: value.date, amount: value.amount } : null;
}

/** A payee's name, key and counts, or null when any doesn't check out. */
function readTotals(value: Record<string, unknown>) {
  const ok = isText(value.key, MAX_NAME_LENGTH) && isText(value.name, MAX_NAME_LENGTH) && isAmount(value.total, 1) && isAmount(value.count, 1);
  return ok ? { key: value.key as string, name: value.name as string, total: value.total as number, count: value.count as number } : null;
}

function readPayee(value: unknown): PayeeSpend | null {
  if (!isRecord(value)) return null;
  const totals = readTotals(value);
  const byMonth = readByMonth(value.byMonth);
  const largest = readLargest(value.largest);
  if (!totals || !byMonth || !largest) return null;
  return { ...totals, cardLump: value.cardLump === true, byMonth, largest };
}

function readGroups(value: unknown, keys: ReadonlySet<string>): Record<string, SpendingGroupId> | null {
  if (!isRecord(value)) return null;
  const entries = Object.entries(value);
  return entries.every(([key, group]) => keys.has(key) && isSpendingGroupId(group))
    ? (value as Record<string, SpendingGroupId>)
    : null;
}

function readGoal(value: unknown): GoalDraft | null {
  if (!isRecord(value) || !Number.isInteger(value.id) || !(GOAL_KINDS as readonly unknown[]).includes(value.kind)) return null;
  if (!isText(value.name, MAX_GOAL_NAME_LENGTH) || !isText(value.amount, 20) || !isText(value.month, 7)) return null;
  return { id: value.id as number, kind: value.kind as GoalKind, name: value.name, amount: value.amount, month: value.month };
}

function readCashFlow(value: unknown): CashFlow | undefined {
  if (!isRecord(value) || !isAmount(value.income) || !isAmount(value.spending)) return undefined;
  return { income: value.income, spending: value.spending };
}

function readList<T>(value: unknown, max: number, read: (item: unknown) => T | null): T[] | null {
  if (!Array.isArray(value) || value.length > max) return null;
  const items = value.map(read);
  return items.every((item): item is T => item !== null) ? items : null;
}

/**
 * A saved analysis, checked: a known step, 1 to 36 months, at most
 * MAX_SAVED_PAYEES payees with whole-number amounts, groups only for those
 * payees, and at most MAX_GOALS goals. Null for anything else, so a broken
 * or older row starts the tool over rather than breaking it.
 */
export function parseSavedAnalysis(raw: unknown): SavedAnalysis | null {
  if (!isRecord(raw) || raw.version !== 1 || !STEPS.includes(raw.step as SavedStep)) return null;
  if (!Number.isInteger(raw.months) || (raw.months as number) < 1 || (raw.months as number) > MAX_MONTHS) return null;
  const payees = readList(raw.payees, MAX_SAVED_PAYEES, readPayee);
  const goals = readList(raw.goals, MAX_GOALS, readGoal);
  if (!payees || !goals) return null;
  const groups = readGroups(raw.groups, new Set(payees.map((p) => p.key)));
  if (!groups) return null;
  const cashFlow = readCashFlow(raw.cashFlow);
  return {
    version: 1,
    step: raw.step as SavedStep,
    months: raw.months as number,
    payees,
    groups,
    sorted: raw.sorted === true,
    goals,
    ...(cashFlow ? { cashFlow } : {}),
    ...(raw.applied === true ? { applied: true as const } : {}),
  };
}
