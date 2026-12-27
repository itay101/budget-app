import { numberToMilliunits } from "./money";
import { addMonths, currentBudgetMonth, formatBudgetMonth, parseBudgetMonth } from "./budgetMonth";
import type { Target } from "./targets";

/**
 * The goals the Statement Tool asks about (#344, plan #336): picked from a
 * short list, each with an amount and a month, and each becomes a category
 * with a dated Have a balance of target (ADR 0011).
 */
export const GOAL_KINDS = ["emergencyFund", "payOffDebt", "bigPurchase", "monthAhead", "other"] as const;

export type GoalKind = (typeof GOAL_KINDS)[number];

/** How many goals the step takes. */
export const MAX_GOALS = 5;

/** The longest name an Other goal takes, as a category name. */
export const MAX_GOAL_NAME_LENGTH = 60;

/** CategoryTarget.amount is a Postgres Int. */
const MAX_GOAL_AMOUNT = 2_147_483_647;

/** A goal as the form holds it: what the user typed, not yet checked. */
export type GoalDraft = {
  id: number;
  kind: GoalKind;
  /** Only an Other goal's own name. */
  name: string;
  /** In currency units, as typed. */
  amount: string;
  /** "yyyy-mm". */
  month: string;
};

export type Goal = {
  kind: GoalKind;
  /** An Other goal's name; null for the listed kinds, which take their label. */
  name: string | null;
  amount: number;
  /** The goal's month, as its UTC first. */
  dueMonth: Date;
};

/** A new goal's month: a year from now. */
export function defaultGoalMonth(today: Date): string {
  return formatBudgetMonth(addMonths(currentBudgetMonth(today), 12));
}

function goalAmount(input: string): number | null {
  const amount = numberToMilliunits(Number(input.trim().replace(/,/g, "")));
  return input.trim() && Number.isFinite(amount) && amount > 0 && amount <= MAX_GOAL_AMOUNT ? amount : null;
}

function goalName(draft: GoalDraft): string | null | undefined {
  if (draft.kind !== "other") return null;
  const name = draft.name.trim();
  return name && name.length <= MAX_GOAL_NAME_LENGTH ? name : undefined;
}

/**
 * The goal a draft describes, or null while it's incomplete: an amount
 * above zero, a month from this one on, and a name for Other.
 */
export function readGoal(draft: GoalDraft, today: Date): Goal | null {
  const amount = goalAmount(draft.amount);
  const dueMonth = parseBudgetMonth(draft.month);
  const name = goalName(draft);
  if (amount === null || !dueMonth || name === undefined) return null;
  if (dueMonth.getTime() < currentBudgetMonth(today).getTime()) return null;
  return { kind: draft.kind, name, amount, dueMonth };
}

/** The goals, or null while any draft is incomplete. */
export function readGoals(drafts: readonly GoalDraft[], today: Date): Goal[] | null {
  const goals = drafts.map((draft) => readGoal(draft, today));
  return goals.every((goal): goal is Goal => goal !== null) ? goals : null;
}

/** A goal's target: a Have a balance of by its month. */
export function goalTarget(goal: Goal): Target {
  return {
    kind: "BALANCE",
    cadence: null,
    amount: goal.amount,
    weekday: null,
    dueDay: null,
    dueDate: goal.dueMonth,
  };
}
