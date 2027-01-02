import type { Prisma } from "@prisma/client";
import { auditedCreate, auditedUpdate } from "@/lib/audit";
import { currentBudgetMonth } from "@/lib/budgetMonth";

/** Where a loan's new paired category goes, unless a group by that name is renamed (ADR 0050). */
export const LOAN_PAYMENTS_GROUP = "Loan Payments";

type Tx = Prisma.TransactionClient;

async function loanPaymentsGroup(tx: Tx, budgetId: string, actorId: string) {
  // An ordinary group, found by name: the user may rename, reorder or hide
  // it like any other, unlike Credit Card Payments.
  const existing = await tx.categoryGroup.findFirst({
    where: { budgetId, name: LOAN_PAYMENTS_GROUP, systemKind: null },
  });
  if (existing) return existing;

  const last = await tx.categoryGroup.findFirst({
    where: { budgetId },
    orderBy: { sortOrder: "desc" },
    select: { sortOrder: true },
  });
  const sortOrder = (last?.sortOrder ?? -1) + 1;
  return auditedCreate({
    tx,
    budgetId,
    entityType: "CATEGORY_GROUP",
    actorId,
    apply: () => tx.categoryGroup.create({ data: { budgetId, name: LOAN_PAYMENTS_GROUP, sortOrder } }),
    entityId: (group) => group.id,
    fields: (group) => ({ name: group.name, sortOrder: group.sortOrder }),
  });
}

/**
 * Gives a loan's paired category its debt payment target (ADR 0052): the
 * loan's monthly payment, as a monthly Set aside due on the month's last
 * day, from this month on.
 */
async function createDebtPaymentTarget(
  tx: Tx,
  { budgetId, actorId, categoryId, amount }: { budgetId: string; actorId: string; categoryId: string; amount: number },
) {
  const data = {
    categoryId,
    startMonth: currentBudgetMonth(),
    kind: "SET_ASIDE" as const,
    cadence: "MONTHLY" as const,
    amount,
    dueDay: 31,
  };
  await auditedCreate({
    tx,
    budgetId,
    entityType: "CATEGORY_TARGET",
    actorId,
    apply: () => tx.categoryTarget.create({ data }),
    entityId: (row) => row.id,
    fields: () => data,
  });
}

/**
 * Creates a category named after the loan and pairs it with the loan
 * account (ADR 0050): the money for the loan's payments is assigned here,
 * and a payment to the loan comes out of it. With a monthly payment, it
 * gets that payment as its target (ADR 0052).
 */
export async function createLoanCategory(
  tx: Tx,
  {
    budgetId,
    actorId,
    account,
  }: { budgetId: string; actorId: string; account: { id: string; name: string; minimumPayment: number } },
) {
  const group = await loanPaymentsGroup(tx, budgetId, actorId);
  const last = await tx.category.findFirst({
    where: { categoryGroupId: group.id },
    orderBy: { sortOrder: "desc" },
    select: { sortOrder: true },
  });
  const sortOrder = (last?.sortOrder ?? -1) + 1;
  const category = await auditedCreate({
    tx,
    budgetId,
    entityType: "CATEGORY",
    actorId,
    apply: () =>
      tx.category.create({
        data: { categoryGroupId: group.id, name: account.name, sortOrder, loanForAccountId: account.id },
      }),
    entityId: (category) => category.id,
    fields: (category) => ({
      categoryGroupId: group.id,
      name: category.name,
      sortOrder: category.sortOrder,
      loanForAccountId: account.id,
    }),
  });
  if (account.minimumPayment > 0) {
    await createDebtPaymentTarget(tx, { budgetId, actorId, categoryId: category.id, amount: account.minimumPayment });
  }
  return category;
}

/**
 * Unpairs a loan's category when the loan closes, like YNAB (ADR 0054):
 * the category stays, with its money, target and history, as an ordinary
 * category. Reopening the loan doesn't pair it again.
 */
export async function unpairLoanCategory(
  tx: Tx,
  { budgetId, actorId, accountId }: { budgetId: string; actorId: string; accountId: string },
) {
  const category = await tx.category.findUnique({ where: { loanForAccountId: accountId }, select: { id: true } });
  if (!category) return;
  await auditedUpdate({
    tx,
    budgetId,
    entityType: "CATEGORY",
    entityId: category.id,
    actorId,
    before: { loanForAccountId: accountId },
    after: { loanForAccountId: null },
    apply: () => tx.category.update({ where: { id: category.id }, data: { loanForAccountId: null } }),
  });
}
