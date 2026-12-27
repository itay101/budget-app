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
  /** An open account on the Budget, now or at some point. */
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
}: {
  saved: GettingStartedSaved;
  openAccounts: number;
  /** Ready to Assign, in milliunits. */
  readyToAssign: number;
}): GettingStartedState {
  const accountNow = openAccounts > 0;
  const account = saved.accountAt !== null || accountNow;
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
 * The optional statement step (#345, plan #336): "Get suggestions from your
 * bank statement", which opens the Statement Tool. It has no tick and isn't
 * one of the three steps, so it never holds the checklist back and isn't
 * counted in its progress; hiding the checklist hides it too. Running the
 * tool is a choice, not part of a working budget, and nothing in the
 * Budget's data shows it was "done": applying suggestions is optional too.
 * What it does read is whether an analysis is saved (ADR 0032), so it can
 * offer to pick that one up instead of starting over.
 */
export type StatementStep = "start" | "resume";

export function statementStep(savedAnalysisAt: Date | null): StatementStep {
  return savedAnalysisAt === null ? "start" : "resume";
}

/** When the Budget's Statement Tool analysis was last saved, if it is. */
export async function savedStatementAnalysisAt(budgetId: string): Promise<Date | null> {
  const row = await prisma.statementAnalysis.findUnique({ where: { budgetId }, select: { updatedAt: true } });
  return row?.updatedAt ?? null;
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
