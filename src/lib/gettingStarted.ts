import { prisma } from "@/lib/prisma";

/**
 * The Getting started checklist on the budget page (#332, onboarding map
 * #313). Its ticks are worked out from the Budget's own data every time,
 * so it picks up where the person left off on any device; only "hidden"
 * is saved (Budget.gettingStartedHiddenAt).
 */
export type GettingStartedSteps = {
  /** Always true: the checklist only exists on a Budget. */
  budget: boolean;
  /** An open account on the Budget. */
  account: boolean;
  /** Ready to Assign is zero, with an account to hold the money. */
  assigned: boolean;
};

export type GettingStartedState = {
  steps: GettingStartedSteps;
  allDone: boolean;
  /** Whether the budget page shows the checklist. */
  show: boolean;
};

/**
 * Where the checklist stands. "Assign every shekel" can't be done before
 * there's an account, even though Ready to Assign is zero then too.
 */
export function gettingStartedState({
  hiddenAt,
  openAccounts,
  readyToAssign,
}: {
  hiddenAt: Date | null;
  openAccounts: number;
  /** Ready to Assign, in milliunits. */
  readyToAssign: number;
}): GettingStartedState {
  const account = openAccounts > 0;
  const steps = { budget: true, account, assigned: account && readyToAssign === 0 };
  const allDone = steps.budget && steps.account && steps.assigned;
  return { steps, allDone, show: hiddenAt === null && !allDone };
}

/**
 * Hides the checklist for good: the person's Hide, or all three steps
 * done (so new income later doesn't bring it back). A per-Budget display
 * choice, like a default Budget, so it writes no AuditEntry. Does nothing
 * when it's already hidden.
 */
export async function hideGettingStarted(budgetId: string, now: Date = new Date()): Promise<void> {
  await prisma.budget.updateMany({
    where: { id: budgetId, gettingStartedHiddenAt: null },
    data: { gettingStartedHiddenAt: now },
  });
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
