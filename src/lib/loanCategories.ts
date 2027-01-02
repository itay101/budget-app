import type { Prisma } from "@prisma/client";
import { auditedCreate } from "@/lib/audit";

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
 * Creates a category named after the loan and pairs it with the loan
 * account (ADR 0050): the money for the loan's payments is assigned here,
 * and a payment to the loan comes out of it.
 */
export async function createLoanCategory(
  tx: Tx,
  { budgetId, actorId, account }: { budgetId: string; actorId: string; account: { id: string; name: string } },
) {
  const group = await loanPaymentsGroup(tx, budgetId, actorId);
  const last = await tx.category.findFirst({
    where: { categoryGroupId: group.id },
    orderBy: { sortOrder: "desc" },
    select: { sortOrder: true },
  });
  const sortOrder = (last?.sortOrder ?? -1) + 1;
  return auditedCreate({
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
}
