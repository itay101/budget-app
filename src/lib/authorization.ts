import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import type { Budget, User } from "@prisma/client";
import { UserError } from "@/lib/userError";

/**
 * Prisma `where` fragment: Budgets a given user can access — the ones
 * they own, plus the ones they collaborate on (ADR 0001: ownership is
 * `Budget.ownerId`, not a BudgetMembership row, so both have to be
 * checked). Exported so callers that already have their own `where`
 * clause (e.g. a list query) can splice it in rather than re-fetching.
 */
export function accessibleBudgetWhere(userId: string) {
  return {
    OR: [{ ownerId: userId }, { memberships: { some: { userId } } }],
  };
}

/**
 * Resolves and authorizes a Budget by id for the signed-in user — the
 * single chokepoint every action/page that takes a `budgetId` (directly,
 * or by first resolving one from an accountId/categoryId/etc.) should
 * route through. Throws the same "Budget not found" whether the budget
 * doesn't exist, is deleted, or simply isn't this user's to see, so a
 * client guessing ids learns nothing from the difference.
 */
export async function requireBudgetAccess(
  budgetId: string,
  user?: User,
): Promise<{ user: User; budget: Budget }> {
  const currentUser = user ?? (await getCurrentUser());
  const budget = await prisma.budget.findFirst({
    where: {
      id: budgetId,
      deleted: false,
      ...accessibleBudgetWhere(currentUser.id),
    },
  });
  if (!budget) {
    throw new UserError("budgetNotFound");
  }
  return { user: currentUser, budget };
}

/**
 * Same check, but for the Owner-only subset of Budget actions (rename,
 * delete — see CONTEXT.md's Owner definition). A Collaborator gets the
 * same "Budget not found" as someone with no access at all, rather than
 * a "you're not the owner" that would confirm the budget exists.
 */
export async function requireBudgetOwnership(
  budgetId: string,
  user?: User,
): Promise<{ user: User; budget: Budget }> {
  const currentUser = user ?? (await getCurrentUser());
  const budget = await prisma.budget.findFirst({
    where: { id: budgetId, deleted: false, ownerId: currentUser.id },
  });
  if (!budget) {
    throw new UserError("budgetNotFound");
  }
  return { user: currentUser, budget };
}

/**
 * Authorizes access to an Account by id, via the Budget it belongs to.
 * Every mutation that takes an `accountId` straight from client input
 * (createTransaction, importTransactions, ...) needs this — otherwise
 * any signed-in user could pass any accountId, including one from a
 * Budget they have no access to.
 *
 * Like requireBudgetAccess, `user` defaults to the signed-in User; the
 * shared write functions (#286) pass the acting User instead, so the REST
 * API can run the same checks for a bearer-token caller.
 */
export async function requireAccountAccess(accountId: string, user?: User) {
  const account = await prisma.account.findUnique({
    where: { id: accountId },
    select: { budgetId: true },
  });
  if (!account) {
    throw new UserError("accountNotFound");
  }
  const access = await requireBudgetAccess(account.budgetId, user);
  return { user: access.user, budgetId: account.budgetId };
}

/** Authorizes access to a Transaction by id, via its Account's Budget. */
export async function requireTransactionAccess(transactionId: string, user?: User) {
  const transaction = await prisma.transaction.findUnique({
    where: { id: transactionId },
    select: { account: { select: { budgetId: true } } },
  });
  if (!transaction) {
    throw new UserError("transactionNotFound");
  }
  const access = await requireBudgetAccess(transaction.account.budgetId, user);
  return { user: access.user, budgetId: transaction.account.budgetId };
}

/** Authorizes access to a Scheduled Transaction by id (#243), via its
 * Budget. */
export async function requireScheduledTransactionAccess(scheduleId: string) {
  const schedule = await prisma.scheduledTransaction.findUnique({
    where: { id: scheduleId },
    select: { budgetId: true },
  });
  if (!schedule) {
    throw new UserError("scheduledTransactionNotFound");
  }
  const { user } = await requireBudgetAccess(schedule.budgetId);
  return { user, budgetId: schedule.budgetId };
}

/** Authorizes access to a Payee by id (#274), via its Budget. Also
 * returns the payee's name and hidden flag, which every Payees action
 * checks first. */
export async function requirePayeeAccess(payeeId: string) {
  const payee = await prisma.payee.findUnique({
    where: { id: payeeId },
    select: { budgetId: true, name: true, hidden: true },
  });
  if (!payee) {
    throw new UserError("payeeNotFound");
  }
  const { user } = await requireBudgetAccess(payee.budgetId);
  return { user, budgetId: payee.budgetId, name: payee.name, hidden: payee.hidden };
}

/** Authorizes access to a Payee Rename Rule (#276, ADR 0021) by id, via
 * its Budget. Returns the rule as stored, and its payee's name so an
 * action can refuse a built-in payee. */
export async function requirePayeeRenameRuleAccess(ruleId: string) {
  const rule = await prisma.payeeRenameRule.findUnique({
    where: { id: ruleId },
    select: { budgetId: true, payeeId: true, kind: true, text: true, payee: { select: { name: true } } },
  });
  if (!rule) {
    throw new UserError("renameRuleNotFound");
  }
  const { user } = await requireBudgetAccess(rule.budgetId);
  const { payee, ...stored } = rule;
  return { user, ...stored, payeeName: payee.name };
}

/** Authorizes access to a CategoryGroup by id, via its Budget. Also
 * returns its `systemKind`, so an action can refuse to edit the system
 * Inflow group (assertNotSystem, src/lib/systemCategories.ts). */
export async function requireCategoryGroupAccess(categoryGroupId: string) {
  const group = await prisma.categoryGroup.findUnique({
    where: { id: categoryGroupId },
    select: { budgetId: true, systemKind: true },
  });
  if (!group) {
    throw new UserError("categoryGroupNotFound");
  }
  const { user } = await requireBudgetAccess(group.budgetId);
  return { user, budgetId: group.budgetId, systemKind: group.systemKind };
}

/** Authorizes access to a Category by id, via its CategoryGroup's Budget.
 * Also returns its `systemKind`, so an action can refuse to edit
 * Inflow: Ready to Assign (assertNotSystem, src/lib/systemCategories.ts). */
export async function requireCategoryAccess(categoryId: string, user?: User) {
  const category = await prisma.category.findUnique({
    where: { id: categoryId },
    select: { systemKind: true, paymentForAccountId: true, categoryGroup: { select: { budgetId: true } } },
  });
  if (!category) {
    throw new UserError("categoryNotFound");
  }
  const access = await requireBudgetAccess(category.categoryGroup.budgetId, user);
  return {
    user: access.user,
    budgetId: category.categoryGroup.budgetId,
    systemKind: category.systemKind,
    paymentForAccountId: category.paymentForAccountId,
  };
}
