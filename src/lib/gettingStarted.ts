import { prisma } from "@/lib/prisma";

/**
 * The Getting started checklist on the budget page (#332, onboarding map
 * #313). Progress is saved on the Budget in the database, not in the
 * browser: each step's tick is stored the first time the Budget's data
 * shows it done (Budget.gettingStartedAccountAt / AssignedAt), and once
 * stored it stays ticked. So the checklist picks up where the person left
 * off after a reload, a sign-out or on another device, and a step doesn't
 * untick when, say, new income lifts Ready to Assign again. Hiding it is
 * saved the same way (Budget.gettingStartedHiddenAt).
 */
export type GettingStartedSteps = {
  /** Always true: the checklist only exists on a Budget. */
  budget: boolean;
  /** An open account on the Budget, now or at some point: the statement step (#370). */
  account: boolean;
  /** Ready to Assign reached zero with an account, now or at some point. */
  assigned: boolean;
};

/** What's saved on the Budget for the checklist. */
export type GettingStartedSaved = {
  hiddenAt: Date | null;
  accountAt: Date | null;
  assignedAt: Date | null;
};

export type GettingStartedState = {
  steps: GettingStartedSteps;
  allDone: boolean;
  /** Whether the budget page shows the checklist. */
  show: boolean;
  /** Steps done now that aren't saved yet: record them. */
  toSave: { account: boolean; assigned: boolean };
};

/**
 * Where the checklist stands: a step is ticked when it's saved as done or
 * the Budget's data shows it done now. "Assign every shekel" can't be done
 * before there's an account, even though Ready to Assign is zero then too.
 */
export function gettingStartedState({
  saved,
  openAccounts,
  readyToAssign,
  statement = "start",
}: {
  saved: GettingStartedSaved;
  openAccounts: number;
  /** Ready to Assign, in milliunits. */
  readyToAssign: number;
  /** Where the statement tool stands: an analysis in progress keeps the account step open (#382). */
  statement?: StatementStep;
}): GettingStartedState {
  const accountNow = openAccounts > 0;
  const account = accountStepDone(saved.accountAt !== null || accountNow, statement);
  const assignedNow = accountNow && readyToAssign === 0;
  const assigned = saved.assignedAt !== null || assignedNow;
  const steps = { budget: true, account, assigned };
  const allDone = steps.budget && steps.account && steps.assigned;
  return {
    steps,
    allDone,
    show: saved.hiddenAt === null && !allDone,
    toSave: { account: accountNow && saved.accountAt === null, assigned: assignedNow && saved.assignedAt === null },
  };
}

/** The checklist's saved progress, read from the Budget row. */
export function savedGettingStarted(budget: {
  gettingStartedHiddenAt: Date | null;
  gettingStartedAccountAt: Date | null;
  gettingStartedAssignedAt: Date | null;
}): GettingStartedSaved {
  return {
    hiddenAt: budget.gettingStartedHiddenAt,
    accountAt: budget.gettingStartedAccountAt,
    assignedAt: budget.gettingStartedAssignedAt,
  };
}

/**
 * Saves the steps the Budget's data shows done for the first time, and,
 * once all three are done, hides the checklist for good. A per-Budget
 * display record, like a default Budget, so it writes no AuditEntry. Each
 * column is only ever set from null, so a step keeps the moment it was
 * first done and a later visit never moves it.
 */
export async function recordGettingStartedProgress(
  budgetId: string,
  state: Pick<GettingStartedState, "toSave" | "allDone">,
  now: Date = new Date(),
): Promise<void> {
  const writes = [];
  if (state.toSave.account) {
    writes.push(
      prisma.budget.updateMany({
        where: { id: budgetId, gettingStartedAccountAt: null },
        data: { gettingStartedAccountAt: now },
      }),
    );
  }
  if (state.toSave.assigned) {
    writes.push(
      prisma.budget.updateMany({
        where: { id: budgetId, gettingStartedAssignedAt: null },
        data: { gettingStartedAssignedAt: now },
      }),
    );
  }
  await Promise.all(writes);
  if (state.allDone) await hideGettingStarted(budgetId, now);
}

/**
 * Hides the checklist for good: the person's Hide, or all three steps
 * done. Does nothing when it's already hidden.
 */
export async function hideGettingStarted(budgetId: string, now: Date = new Date()): Promise<void> {
  await prisma.budget.updateMany({
    where: { id: budgetId, gettingStartedHiddenAt: null },
    data: { gettingStartedHiddenAt: now },
  });
}

/**
 * The statement side of the account step (#345, #370, ADR 0038): "Set up
 * from your bank statement" opens the Statement Tool, which opens the bank
 * account and its cards. What it reads here is the analysis saved on the
 * Budget (ADR 0032): none ("start"), saved and not yet applied ("resume"),
 * or applied to the budget ("applied"). The analysis is saved once the
 * accounts are opened (#382), so "resume" means the categories and goals
 * are still to come: the step waits for them, and offers to continue.
 */
export type StatementStep = "start" | "resume" | "applied";

export function statementStep(saved: { applied: boolean } | null): StatementStep {
  if (saved === null) return "start";
  return saved.applied ? "applied" : "resume";
}

/** The Budget's saved Statement Tool analysis, if any: only whether its plan was applied. */
export async function savedStatementAnalysis(budgetId: string): Promise<{ applied: boolean } | null> {
  const row = await prisma.statementAnalysis.findUnique({ where: { budgetId }, select: { data: true } });
  if (!row) return null;
  const data = row.data;
  return { applied: typeof data === "object" && data !== null && !Array.isArray(data) && data.applied === true };
}

/**
 * Marks the Budget's saved analysis as applied once its plan is added to
 * the budget (#382), so the checklist's statement step ticks. Nothing to
 * mark when none is saved.
 */
export async function markStatementAnalysisApplied(budgetId: string): Promise<void> {
  const row = await prisma.statementAnalysis.findUnique({ where: { budgetId }, select: { data: true } });
  const data = row?.data;
  if (typeof data !== "object" || data === null || Array.isArray(data)) return;
  await prisma.statementAnalysis.update({ where: { budgetId }, data: { data: { ...data, applied: true } } });
}

/** The account step is done once the Budget has an account, unless an analysis is still on its way to categories and goals (#382). */
export function accountStepDone(account: boolean, statement: StatementStep): boolean {
  return account && statement !== "resume";
}

/** How many open accounts the Budget has. */
export function countOpenAccounts(budgetId: string): Promise<number> {
  return prisma.account.count({ where: { budgetId, closed: false } });
}

/** Every account on the Budget, closed ones too: any of them keeps its
 * currency fixed in the checklist's Change sheet. */
export function countAllAccounts(budgetId: string): Promise<number> {
  return prisma.account.count({ where: { budgetId } });
}
