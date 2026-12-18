// The transaction writes the account pages and the REST API share (#286,
// #285). Each takes the acting User and an already-parsed input, runs the
// same access checks and ledger bookkeeping the server actions always
// ran, and returns the accounts whose pages it touched. The server actions
// in ./actions parse their FormData, call these and revalidate.
//
// Not a "use server" module on purpose: these take a User object, and
// exporting them from a server-action file would let a browser call them
// with any User it liked.

import type { FlagColor, User } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  accessibleBudgetWhere,
  requireAccountAccess,
  requireBudgetAccess,
} from "@/lib/authorization";
import { auditedCreate, auditedDelete, diffFields, recordAuditEntries } from "@/lib/audit";
import { assertCategoryUsable } from "@/lib/systemCategories";
import { parseTransferPayeeName } from "@/lib/transfers";
import { UserError } from "@/lib/userError";
import { applyBalanceDelta, findOrCreatePayee } from "./ledger";
import { createTransferPair, deleteTransferPair, resolveTransferTarget } from "./transfers";
import { applyTransactionEdit } from "./applyTransactionEdit";
import { assertNotOwnedBySplit, deleteSplitLines, splitOwnershipSelect } from "./splitTransactions";

export type NewTransactionInput = {
  accountId: string;
  date: Date;
  /** A payee's name, a "Transfer: <account>" choice, or "" for none. */
  payeeName: string;
  categoryId: string | null;
  memo: string | null;
  /** Milliunits, signed: inflows positive, outflows negative. */
  amount: number;
  /** For a Transfer: an unlinked row in the other account to pair with
   * instead of creating its twin (#138). */
  linkTransactionId: string | null;
};

/**
 * Creates one transaction. A "Transfer: <account>" payee creates (or
 * links) the paired row instead (ADR 0007). Returns the new row's id and
 * the accounts it touched.
 */
export async function createTransactionAs(
  actor: User,
  input: NewTransactionInput,
): Promise<{ transactionId: string; accountIds: string[] }> {
  const { accountId, date, payeeName, categoryId, memo, amount, linkTransactionId } = input;
  const { user, budgetId } = await requireAccountAccess(accountId, actor);

  return prisma.$transaction(async (tx) => {
    const account = await tx.account.findUniqueOrThrow({
      where: { id: accountId },
      select: { onBudget: true },
    });

    // ADR 0007: a "Transfer: <account>" payee choice creates (or links) the
    // paired row instead of writing an ordinary payee transaction.
    const transferTarget = payeeName
      ? await resolveTransferTarget(tx, budgetId, accountId, payeeName)
      : null;
    if (payeeName && parseTransferPayeeName(payeeName) && !transferTarget) {
      throw new UserError("transferAccountNotFound");
    }

    if (transferTarget) {
      // Category goes on the on-budget side; assertCategoryUsable when that
      // side is this account, otherwise the helper still checks budget/system.
      if (categoryId) {
        const categoryAccountId = account.onBudget ? accountId : transferTarget.id;
        await assertCategoryUsable(tx, categoryId, {
          budgetId,
          accountId: categoryAccountId,
        });
      }
      const pair = await createTransferPair(tx, {
        budgetId,
        actorId: user.id,
        fromAccountId: accountId,
        fromOnBudget: account.onBudget,
        other: transferTarget,
        date,
        amount,
        memo,
        categoryId,
        linkTransactionId,
      });
      return { transactionId: pair.fromId, accountIds: [accountId, transferTarget.id] };
    }

    await assertCategoryUsable(tx, categoryId, { budgetId, accountId });
    const payeeId = payeeName
      ? await findOrCreatePayee(tx, budgetId, payeeName, user.id)
      : null;

    const transaction = await auditedCreate({
      tx,
      budgetId,
      entityType: "TRANSACTION",
      actorId: user.id,
      apply: () =>
        tx.transaction.create({
          data: { accountId, payeeId, categoryId, date, amount, memo },
        }),
      entityId: (row) => row.id,
      fields: () => ({ accountId, payeeId, categoryId, date, amount, memo }),
    });

    await applyBalanceDelta(tx, accountId, amount);
    return { transactionId: transaction.id, accountIds: [accountId] };
  });
}

/** The fields an edit changes; a field left out stays as it is. */
export type TransactionEditInput = {
  transactionId: string;
  date?: Date;
  /** A payee's name, a "Transfer: <account>" choice, or "" for none. */
  payeeName?: string;
  categoryId?: string | null;
  memo?: string | null;
  /** Milliunits, signed. */
  amount?: number;
  /** Turning a Transfer into an ordinary row unlinks its twin; the caller
   * has to say so (#138). */
  confirmUnlink?: boolean;
  linkTransactionId?: string | null;
};

/** What a delete loads first. */
const DELETE_SELECT = {
  accountId: true,
  amount: true,
  date: true,
  payeeId: true,
  categoryId: true,
  memo: true,
  transferTransactionId: true,
  account: { select: { budgetId: true } },
  ...splitOwnershipSelect,
  _count: { select: { splitLines: true } },
} as const;

/** What an edit loads first: a delete's fields, plus whether the account
 * is on budget. */
const EDIT_SELECT = {
  ...DELETE_SELECT,
  account: { select: { budgetId: true, onBudget: true } },
} as const;

/**
 * Edits one transaction through applyTransactionEdit, which keeps the
 * account balance, Transfer twins and payees in step. A split's line is
 * refused (ADR 0016). Returns the accounts it touched, or null when the
 * input changes nothing.
 */
export async function updateTransactionAs(
  actor: User,
  input: TransactionEditInput,
): Promise<string[] | null> {
  const { transactionId, payeeName } = input;
  const transaction = await prisma.transaction.findUniqueOrThrow({
    where: { id: transactionId },
    select: EDIT_SELECT,
  });
  const { user } = await requireBudgetAccess(transaction.account.budgetId, actor);
  assertNotOwnedBySplit(transaction);

  const data: {
    date?: Date;
    categoryId?: string | null;
    memo?: string | null;
    amount?: number;
  } = {};
  if (input.date !== undefined) data.date = input.date;
  if (input.categoryId !== undefined) data.categoryId = input.categoryId;
  if (input.memo !== undefined) data.memo = input.memo;
  if (input.amount !== undefined) data.amount = input.amount;

  if (payeeName === undefined && Object.keys(data).length === 0) {
    return null;
  }

  return prisma.$transaction((tx) =>
    applyTransactionEdit(tx, {
      transactionId,
      transaction,
      budgetId: transaction.account.budgetId,
      actorId: user.id,
      data,
      payeeName,
      confirmUnlink: input.confirmUnlink ?? false,
      linkTransactionId: input.linkTransactionId ?? null,
    }),
  );
}

/**
 * Deletes one transaction and backs its amount out of the account's
 * cached `balance`. A split's lines go with it (ADR 0016), and so does a
 * Transfer's twin (ADR 0007). Returns the accounts it touched.
 */
export async function deleteTransactionAs(actor: User, transactionId: string): Promise<string[]> {
  const transaction = await prisma.transaction.findUniqueOrThrow({
    where: { id: transactionId },
    select: DELETE_SELECT,
  });
  const { user } = await requireBudgetAccess(transaction.account.budgetId, actor);
  assertNotOwnedBySplit(transaction);
  const budgetId = transaction.account.budgetId;

  return prisma.$transaction(async (tx) => {
    // ADR 0016: a split's lines (and their Transfer counterparts) go first.
    const splitAccountIds = transaction._count?.splitLines
      ? await deleteSplitLines(tx, { budgetId, actorId: user.id, parentId: transactionId })
      : [];
    if (transaction.transferTransactionId) {
      const twin = await tx.transaction.findUniqueOrThrow({
        where: { id: transaction.transferTransactionId },
        select: {
          id: true,
          accountId: true,
          amount: true,
          date: true,
          payeeId: true,
          categoryId: true,
          memo: true,
          transferTransactionId: true,
        },
      });
      return deleteTransferPair(tx, {
        budgetId,
        actorId: user.id,
        row: { ...transaction, id: transactionId },
        twin,
      });
    }

    await auditedDelete({
      tx,
      budgetId,
      entityType: "TRANSACTION",
      entityId: transactionId,
      actorId: user.id,
      before: {
        accountId: transaction.accountId,
        date: transaction.date,
        payeeId: transaction.payeeId,
        categoryId: transaction.categoryId,
        memo: transaction.memo,
        amount: transaction.amount,
      },
      apply: () => tx.transaction.delete({ where: { id: transactionId } }),
    });
    await applyBalanceDelta(tx, transaction.accountId, -transaction.amount);
    return [transaction.accountId, ...splitAccountIds];
  });
}

/** Where clause for listed transactions in budgets the actor can reach. */
function reachableTransactions(actor: User, transactionIds: string[]) {
  return {
    id: { in: transactionIds },
    account: { budget: { deleted: false, ...accessibleBudgetWhere(actor.id) } },
  };
}

/**
 * Approves every listed Unapproved transaction (ADR 0019). Ids from
 * budgets the actor can't reach, and rows already approved, are silently
 * skipped. Nothing but `approved` changes, so no balance moves. Returns
 * the accounts of the rows it approved.
 */
export async function approveTransactionsAs(actor: User, transactionIds: string[]): Promise<string[]> {
  if (transactionIds.length === 0) return [];
  const pending = await prisma.transaction.findMany({
    where: { ...reachableTransactions(actor, transactionIds), approved: false },
    select: { id: true, accountId: true, account: { select: { budgetId: true } } },
  });
  if (pending.length === 0) return [];

  await prisma.$transaction(async (tx) => {
    await tx.transaction.updateMany({
      where: { id: { in: pending.map((t) => t.id) } },
      data: { approved: true },
    });
    await recordAuditEntries(
      tx,
      pending.map((t) => ({
        budgetId: t.account.budgetId,
        entityType: "TRANSACTION" as const,
        entityId: t.id,
        action: "updated",
        actorId: actor.id,
        changes: diffFields({ approved: false }, { approved: true }),
      })),
    );
  });
  return pending.map((t) => t.accountId);
}

/**
 * Sets or clears the flag on every listed transaction (#245). Ids from
 * budgets the actor can't reach are silently skipped, and so are a
 * split's lines, which carry no flag (ADR 0016). Transfer twins keep
 * their own flag. Only rows whose flag changes are written and audited.
 * Returns their accounts.
 */
export async function setTransactionsFlagAs(
  actor: User,
  transactionIds: string[],
  flag: FlagColor | null,
): Promise<string[]> {
  if (transactionIds.length === 0) return [];
  // Only rows whose flag would change. `flag: { not: X }` alone would
  // miss unflagged rows (SQL `NULL <> X` isn't true), hence the OR.
  const changed = await prisma.transaction.findMany({
    where: {
      ...reachableTransactions(actor, transactionIds),
      parentTransactionId: null,
      ...(flag === null
        ? { flag: { not: null } }
        : { OR: [{ flag: null }, { flag: { not: flag } }] }),
    },
    select: {
      id: true,
      accountId: true,
      flag: true,
      account: { select: { budgetId: true } },
    },
  });
  if (changed.length === 0) return [];

  await prisma.$transaction(async (tx) => {
    await tx.transaction.updateMany({
      where: { id: { in: changed.map((t) => t.id) } },
      data: { flag },
    });
    await recordAuditEntries(
      tx,
      changed.map((t) => ({
        budgetId: t.account.budgetId,
        entityType: "TRANSACTION" as const,
        entityId: t.id,
        action: "updated",
        actorId: actor.id,
        changes: diffFields({ flag: t.flag }, { flag }),
      })),
    );
  });
  return changed.map((t) => t.accountId);
}

/**
 * Marks every listed transaction Cleared or Uncleared (#287). Ids from
 * budgets the actor can't reach are silently skipped, and so are a
 * split's lines (which carry no cleared status, ADR 0016) and Reconciled
 * rows, which only reconciling and un-reconciling change. Only rows whose
 * status changes are written and audited. Nothing but `cleared` changes,
 * so no balance moves. Returns their accounts.
 */
export async function setTransactionsClearedAs(
  actor: User,
  transactionIds: string[],
  cleared: "CLEARED" | "UNCLEARED",
): Promise<string[]> {
  if (transactionIds.length === 0) return [];
  const changed = await prisma.transaction.findMany({
    where: {
      ...reachableTransactions(actor, transactionIds),
      parentTransactionId: null,
      cleared: { notIn: ["RECONCILED", cleared] },
    },
    select: {
      id: true,
      accountId: true,
      cleared: true,
      account: { select: { budgetId: true } },
    },
  });
  if (changed.length === 0) return [];

  await prisma.$transaction(async (tx) => {
    await tx.transaction.updateMany({
      where: { id: { in: changed.map((t) => t.id) } },
      data: { cleared },
    });
    await recordAuditEntries(
      tx,
      changed.map((t) => ({
        budgetId: t.account.budgetId,
        entityType: "TRANSACTION" as const,
        entityId: t.id,
        action: "updated",
        actorId: actor.id,
        changes: diffFields({ cleared: t.cleared }, { cleared }),
      })),
    );
  });
  return changed.map((t) => t.accountId);
}
