// Split transactions (#244 / ADR 0016), shared by the split editor's
// server action and the REST API (#286, #285). Saving a split writes its
// parent and replaces its lines in one database transaction.
//
// Not a "use server" module on purpose: these take a User object.

import type { User } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAccountAccess, requireBudgetAccess } from "@/lib/authorization";
import { auditedCreate, auditedUpdate } from "@/lib/audit";
import { splitLinesError, type SplitLine } from "@/lib/splitLines";
import { STARTING_BALANCE_PAYEE } from "@/lib/payees";
import { parseTransferPayeeName } from "@/lib/transfers";
import { UserError } from "@/lib/userError";
import { applyBalanceDelta, findOrCreatePayee } from "./ledger";
import {
  assertNotOwnedBySplit,
  createSplitLines,
  deleteSplitLines,
  splitOwnershipSelect,
} from "./splitTransactions";

export type SplitInput = {
  date: Date;
  /** The split's payee; a Transfer goes on a line instead. */
  payeeName: string;
  memo: string | null;
  /** The total in milliunits, signed. */
  amount: number;
  lines: SplitLine[];
};

type SplitSaved = { transactionId: string; accountIds: string[] };

/** The checks every split passes before anything is written: the lines
 * add up to the total, and the payee is neither a Transfer nor Starting
 * Balance. */
export function assertValidSplit(input: Pick<SplitInput, "payeeName" | "amount" | "lines">): void {
  const error = splitLinesError(input.amount, input.lines);
  if (error) throw UserError.from(error);
  if (parseTransferPayeeName(input.payeeName)) throw new UserError("splitCantBeTransfer");
  if (input.payeeName === STARTING_BALANCE_PAYEE) throw new UserError("startingBalanceCantBeSplit");
}

/**
 * Saves a split transaction (#244). With `transactionId` it splits that
 * transaction, or replaces the lines of a split it already is; without
 * one it creates a new split on `accountId`.
 *
 * The parent carries the total and alone moves the account balance; the
 * lines must add up to it exactly (ADR 0016). Returns the parent's id and
 * the accounts it touched.
 */
export async function saveSplitTransactionAs(
  actor: User,
  target: { transactionId: string } | { accountId: string },
  input: SplitInput,
): Promise<SplitSaved> {
  assertValidSplit(input);
  return "transactionId" in target
    ? resplitTransaction(actor, target.transactionId, input)
    : createSplitTransaction(actor, target.accountId, input);
}

async function createSplitTransaction(
  actor: User,
  accountId: string,
  input: SplitInput,
): Promise<SplitSaved> {
  if (!accountId) throw new Error("accountId is required");
  const { user, budgetId } = await requireAccountAccess(accountId, actor);
  return prisma.$transaction(async (tx) => {
    const account = await tx.account.findUniqueOrThrow({
      where: { id: accountId },
      select: { onBudget: true },
    });
    const payeeId = input.payeeName ? await findOrCreatePayee(tx, budgetId, input.payeeName, user.id) : null;
    const fields = {
      accountId,
      payeeId,
      categoryId: null,
      date: input.date,
      amount: input.amount,
      memo: input.memo,
    };
    const parent = await auditedCreate({
      tx,
      budgetId,
      entityType: "TRANSACTION",
      actorId: user.id,
      apply: () => tx.transaction.create({ data: fields }),
      entityId: (row) => row.id,
      fields: () => fields,
    });
    await applyBalanceDelta(tx, accountId, input.amount);
    const others = await createSplitLines(tx, {
      budgetId,
      actorId: user.id,
      parent: { id: parent.id, accountId, date: input.date, onBudget: account.onBudget },
      lines: input.lines,
    });
    return { transactionId: parent.id, accountIds: [accountId, ...others] };
  });
}

async function resplitTransaction(
  actor: User,
  transactionId: string,
  input: SplitInput,
): Promise<SplitSaved> {
  const transaction = await prisma.transaction.findUniqueOrThrow({
    where: { id: transactionId },
    select: {
      accountId: true,
      amount: true,
      date: true,
      payeeId: true,
      categoryId: true,
      memo: true,
      transferTransactionId: true,
      payee: { select: { name: true } },
      account: { select: { budgetId: true, onBudget: true } },
      ...splitOwnershipSelect,
    },
  });
  const { user } = await requireBudgetAccess(transaction.account.budgetId, actor);
  assertNotOwnedBySplit(transaction);
  if (transaction.transferTransactionId) throw new UserError("splitCantBeTransfer");
  if (transaction.payee?.name === STARTING_BALANCE_PAYEE) throw new UserError("startingBalanceCantBeSplit");
  const budgetId = transaction.account.budgetId;
  const { accountId } = transaction;

  return prisma.$transaction(async (tx) => {
    const removed = await deleteSplitLines(tx, { budgetId, actorId: user.id, parentId: transactionId });
    const after = {
      date: input.date,
      payeeId: input.payeeName ? await findOrCreatePayee(tx, budgetId, input.payeeName, user.id) : null,
      categoryId: null,
      memo: input.memo,
      amount: input.amount,
    };
    await auditedUpdate({
      tx,
      budgetId,
      entityType: "TRANSACTION",
      entityId: transactionId,
      actorId: user.id,
      before: {
        date: transaction.date,
        payeeId: transaction.payeeId,
        categoryId: transaction.categoryId,
        memo: transaction.memo,
        amount: transaction.amount,
      },
      after,
      apply: () => tx.transaction.update({ where: { id: transactionId }, data: after }),
    });
    await applyBalanceDelta(tx, accountId, input.amount - transaction.amount);
    const added = await createSplitLines(tx, {
      budgetId,
      actorId: user.id,
      parent: { id: transactionId, accountId, date: input.date, onBudget: transaction.account.onBudget },
      lines: input.lines,
    });
    return { transactionId, accountIds: [accountId, ...removed, ...added] };
  });
}
