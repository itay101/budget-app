import type { Prisma } from "@prisma/client";
import { auditedDelete } from "@/lib/audit";
import { removePaymentCategoryOf } from "@/lib/paymentCategories";
import { UserError } from "@/lib/userError";
import { deleteTransactionRows, moveBalancesBack } from "./deleteRows";
import { deleteSchedulesTouchingAccount } from "./scheduledEntry";

type Tx = Prisma.TransactionClient;

const rowSelect = {
  id: true,
  accountId: true,
  date: true,
  payeeId: true,
  categoryId: true,
  memo: true,
  amount: true,
  parentTransactionId: true,
  transferTransactionId: true,
} as const satisfies Prisma.TransactionSelect;

/**
 * Deletes a Closed account and everything recorded in it (#335 / ADR 0027):
 * its transactions (split lines included), its schedules and its Payment
 * Category. Closing keeps history; deleting is the way to take it out of
 * the plan, so whatever its transactions put into Ready to Assign or left
 * uncategorized goes with them.
 *
 * A Transfer goes as a pair (#138): the other account's row is deleted and
 * that account's balance moves back. A row that is a line of a split in
 * another account is refused, the same as deleting it by hand (ADR 0016),
 * since removing it would break that split's sum.
 *
 * Returns the other accounts whose balance changed.
 */
export async function deleteClosedAccount(
  tx: Tx,
  { budgetId, actorId, accountId }: { budgetId: string; actorId: string; accountId: string },
): Promise<string[]> {
  const account = await tx.account.findUniqueOrThrow({
    where: { id: accountId },
    select: { name: true, type: true, onBudget: true, closed: true, balance: true },
  });
  if (!account.closed) throw new UserError("deleteAccountNotClosed");

  const rows = await tx.transaction.findMany({ where: { accountId }, select: rowSelect });
  const ownIds = new Set(rows.map((row) => row.id));
  const twinIds = rows
    .map((row) => row.transferTransactionId)
    .filter((id): id is string => id !== null && !ownIds.has(id));
  const twins =
    twinIds.length === 0
      ? []
      : await tx.transaction.findMany({
          where: { id: { in: twinIds } },
          select: { ...rowSelect, account: { select: { name: true } } },
        });
  const splitTwin = twins.find((twin) => twin.parentTransactionId);
  if (splitTwin) throw new UserError("deleteAccountSplitCounterpart", { account: splitTwin.account.name });

  await deleteSchedulesTouchingAccount(tx, { budgetId, actorId, accountId });

  await deleteTransactionRows(tx, {
    budgetId,
    actorId,
    rows: [...rows, ...twins.map(({ account: _account, ...twin }) => twin)].map(({ id, ...before }) => ({ id, before })),
  });

  await removePaymentCategoryOf(tx, { budgetId, actorId, accountId });

  await auditedDelete({
    tx,
    budgetId,
    entityType: "ACCOUNT",
    entityId: accountId,
    actorId,
    before: {
      name: account.name,
      type: account.type,
      onBudget: account.onBudget,
      closed: account.closed,
      balance: account.balance,
    },
    apply: () => tx.account.delete({ where: { id: accountId } }),
  });

  return moveBalancesBack(tx, twins);
}
