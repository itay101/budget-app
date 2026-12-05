"use server";

// Split transactions (#244 / ADR 0016). Saving a split writes its parent
// and replaces its lines in one database transaction; kept apart from
// ./actions so that file stays within the complexity gate.

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAccountAccess, requireBudgetAccess } from "@/lib/authorization";
import { auditedCreate, auditedUpdate } from "@/lib/audit";
import { numberToMilliunits } from "@/lib/money";
import { parseSplitLines, splitLinesError, type SplitLine } from "@/lib/splitLines";
import { STARTING_BALANCE_PAYEE } from "@/lib/payees";
import { parseTransferPayeeName } from "@/lib/transfers";
import { applyBalanceDelta, findOrCreatePayee } from "./ledger";
import {
  assertNotOwnedBySplit,
  createSplitLines,
  deleteSplitLines,
  splitOwnershipSelect,
} from "./splitTransactions";

const SPLIT_TRANSFER_MESSAGE = "A split can't be a Transfer. Put the Transfer on one of its lines instead.";
const SPLIT_STARTING_BALANCE_MESSAGE = "A Starting Balance can't be split.";

type SplitInput = {
  date: Date;
  payeeName: string;
  memo: string | null;
  amount: number;
  lines: SplitLine[];
};

function revalidateSplitPaths(accountIds: string[]): void {
  for (const id of new Set(accountIds)) revalidatePath(`/accounts/${id}`);
  revalidatePath("/accounts/all");
  revalidatePath("/accounts");
  revalidatePath("/budget");
}

/** Reads and validates the split fields every save sends. */
function parseSplitInput(formData: FormData): SplitInput {
  const amount = numberToMilliunits(Number(formData.get("amount")) || 0);
  const lines = parseSplitLines(String(formData.get("lines") ?? "[]"));
  const error = splitLinesError(amount, lines);
  if (error) throw new Error(error);
  return {
    date: requiredDate(formData),
    payeeName: splitPayeeName(formData),
    memo: String(formData.get("memo") ?? "").trim() || null,
    amount,
    lines,
  };
}

function requiredDate(formData: FormData): Date {
  const dateInput = String(formData.get("date") ?? "");
  if (!dateInput) throw new Error("Date is required");
  return new Date(dateInput);
}

/** The split's payee: anything but a Transfer, which goes on a line. */
function splitPayeeName(formData: FormData): string {
  const payeeName = String(formData.get("payeeName") ?? "").trim();
  if (parseTransferPayeeName(payeeName)) throw new Error(SPLIT_TRANSFER_MESSAGE);
  if (payeeName === STARTING_BALANCE_PAYEE) throw new Error(SPLIT_STARTING_BALANCE_MESSAGE);
  return payeeName;
}

/**
 * Saves a split transaction (#244). Without `transactionId` it creates a
 * new one on `accountId`. With one, it splits that transaction, or
 * replaces the lines of a split it already is.
 *
 * The parent carries the total and alone moves the account balance; the
 * lines must add up to it exactly (ADR 0016).
 */
export async function saveSplitTransaction(formData: FormData): Promise<void> {
  const input = parseSplitInput(formData);
  const transactionId = String(formData.get("transactionId") ?? "");
  const accountIds = transactionId
    ? await resplitTransaction(transactionId, input)
    : await createSplitTransaction(String(formData.get("accountId") ?? ""), input);
  revalidateSplitPaths(accountIds);
}

async function createSplitTransaction(accountId: string, input: SplitInput): Promise<string[]> {
  if (!accountId) throw new Error("accountId is required");
  const { user, budgetId } = await requireAccountAccess(accountId);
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
    return [accountId, ...others];
  });
}

async function resplitTransaction(transactionId: string, input: SplitInput): Promise<string[]> {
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
  const { user } = await requireBudgetAccess(transaction.account.budgetId);
  assertNotOwnedBySplit(transaction);
  if (transaction.transferTransactionId) throw new Error(SPLIT_TRANSFER_MESSAGE);
  if (transaction.payee?.name === STARTING_BALANCE_PAYEE) throw new Error(SPLIT_STARTING_BALANCE_MESSAGE);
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
    return [accountId, ...removed, ...added];
  });
}
