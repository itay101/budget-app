"use server";

// The approve queue and Unmatch (#272 / ADR 0019). Kept apart from
// ./actions: approving is a review marker that never moves a balance, and
// Unmatch's only balance change is the row it recreates.

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { accessibleBudgetWhere, requireTransactionAccess } from "@/lib/authorization";
import { diffFields, recordAuditEntries } from "@/lib/audit";
import { UserError } from "@/lib/userError";
import { applyBalanceDelta } from "./ledger";
import { importedPayeeResolver } from "./importedPayee";

function revalidateReviewPaths(accountIds: string[], { budget = false } = {}): void {
  for (const id of new Set(accountIds)) revalidatePath(`/accounts/${id}`);
  revalidatePath("/accounts/all");
  revalidatePath("/accounts");
  if (budget) revalidatePath("/budget");
}

/**
 * Approves every listed Unapproved transaction: one row's check mark, or
 * "Approve all" for the rows on the page. Ids from budgets this user can't
 * reach, and rows already approved, are silently skipped, as in
 * `setTransactionsFlag`. Nothing but `approved` changes.
 */
export async function approveTransactions(formData: FormData) {
  const transactionIds: unknown = JSON.parse(
    String(formData.get("transactionIds") ?? "[]"),
  );
  if (!Array.isArray(transactionIds) || transactionIds.length === 0) {
    return;
  }

  const user = await getCurrentUser();
  const pending = await prisma.transaction.findMany({
    where: {
      id: { in: transactionIds.map(String) },
      approved: false,
      account: { budget: { deleted: false, ...accessibleBudgetWhere(user.id) } },
    },
    select: { id: true, accountId: true, account: { select: { budgetId: true } } },
  });
  if (pending.length === 0) return;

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
        actorId: user.id,
        changes: diffFields({ approved: false }, { approved: true }),
      })),
    );
  });

  revalidateReviewPaths(pending.map((t) => t.accountId));
}

/**
 * Splits an Import Match back into two transactions (ADR 0019): the row
 * the user entered goes back to Uncleared, approved and not imported, and
 * a new row is created from the file's stored values, Cleared and
 * Unapproved. The new row's amount is the only balance change. A
 * reconciled match has to be un-reconciled first.
 */
export async function unmatchTransaction(formData: FormData) {
  const transactionId = String(formData.get("transactionId") ?? "");
  if (!transactionId) {
    throw new Error("transactionId is required");
  }

  const { user, budgetId } = await requireTransactionAccess(transactionId);
  const row = await prisma.transaction.findUniqueOrThrow({
    where: { id: transactionId },
    select: {
      accountId: true,
      amount: true,
      cleared: true,
      approved: true,
      matchedAt: true,
      importedDate: true,
      importedPayeeName: true,
      importedMemo: true,
      importedAmount: true,
    },
  });
  if (!row.matchedAt || !row.importedDate) {
    throw new Error("Transaction is not an Import Match");
  }
  if (row.cleared === "RECONCILED") {
    throw new UserError("unmatchReconciled");
  }

  const before = {
    cleared: row.cleared,
    approved: row.approved,
    importedDate: row.importedDate,
    importedPayeeName: row.importedPayeeName,
    importedMemo: row.importedMemo,
    importedAmount: row.importedAmount,
    matchedAt: row.matchedAt,
  };
  const restored = {
    cleared: "UNCLEARED" as const,
    approved: true,
    importedDate: null,
    importedPayeeName: null,
    importedMemo: null,
    importedAmount: null,
    matchedAt: null,
  };
  // The file's amount; rows matched before importedAmount existed fall back
  // to the row's own.
  const amount = row.importedAmount ?? row.amount;

  await prisma.$transaction(async (tx) => {
    // Re-checked in the write, so a second Unmatch of the same row (two
    // tabs, a retry) can't recreate the imported row twice.
    const { count } = await tx.transaction.updateMany({
      where: { id: transactionId, matchedAt: { not: null }, cleared: { not: "RECONCILED" } },
      data: restored,
    });
    if (count !== 1) {
      throw new Error("Transaction is not an Import Match");
    }
    const payeeName = row.importedPayeeName?.trim() ?? "";
    const data = {
      accountId: row.accountId,
      // The same payee the import would have given it (ADR 0021).
      payeeId: await importedPayeeResolver(tx, budgetId, user.id)(payeeName),
      date: row.importedDate!,
      amount,
      memo: row.importedMemo,
      cleared: "CLEARED" as const,
      approved: false,
      importedDate: row.importedDate,
      importedPayeeName: row.importedPayeeName,
      importedMemo: row.importedMemo,
      importedAmount: amount,
    };
    const created = await tx.transaction.create({ data });
    await recordAuditEntries(tx, [
      {
        budgetId,
        entityType: "TRANSACTION" as const,
        entityId: transactionId,
        action: "updated",
        actorId: user.id,
        changes: diffFields(before, restored),
      },
      {
        budgetId,
        entityType: "TRANSACTION" as const,
        entityId: created.id,
        action: "created",
        actorId: user.id,
        changes: diffFields({}, data),
      },
    ]);
    await applyBalanceDelta(tx, row.accountId, amount);
  });

  revalidateReviewPaths([row.accountId], { budget: true });
}
