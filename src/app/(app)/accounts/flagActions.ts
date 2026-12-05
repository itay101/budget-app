"use server";

// Transaction flags (#245). Kept apart from ./actions because a flag is a
// presentational marker: it never moves a balance, so none of the
// payee/transfer/balance machinery `updateTransaction` runs through
// (`applyTransactionEdit`) applies, and `/budget` is never revalidated.

import { revalidatePath } from "next/cache";
import type { FlagColor } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { getCurrentBudget } from "@/lib/budget";
import {
  accessibleBudgetWhere,
  requireBudgetAccess,
  requireTransactionAccess,
} from "@/lib/authorization";
import { auditedUpdate, diffFields, recordAuditEntries } from "@/lib/audit";
import { assertNotSplitLine } from "./splitTransactions";
import {
  flagNameAuditField,
  normalizeFlagName,
  parseFlagColor,
} from "@/lib/flags";

/** The account pages a flag change can show on. */
function revalidateFlagPaths(accountIds: string[] = []): void {
  for (const id of new Set(accountIds)) revalidatePath(`/accounts/${id}`);
  revalidatePath("/accounts/all");
  revalidatePath("/accounts");
}

/** Reads the `flag` field: a color, or "" (or anything else) for no flag. */
function flagFrom(formData: FormData): FlagColor | null {
  return parseFlagColor(formData.get("flag"));
}

/**
 * Sets or clears one transaction's flag. A Transfer's counterpart keeps
 * its own flag: the two sides aren't synced (#245).
 */
export async function setTransactionFlag(formData: FormData) {
  const transactionId = String(formData.get("transactionId") ?? "");
  if (!transactionId) {
    throw new Error("transactionId is required");
  }
  const flag = flagFrom(formData);

  const { user, budgetId } = await requireTransactionAccess(transactionId);
  const transaction = await prisma.transaction.findUniqueOrThrow({
    where: { id: transactionId },
    select: { accountId: true, flag: true, parentTransactionId: true },
  });
  assertNotSplitLine(transaction);
  if (transaction.flag === flag) return;

  await prisma.$transaction((tx) =>
    auditedUpdate({
      tx,
      budgetId,
      entityType: "TRANSACTION",
      entityId: transactionId,
      actorId: user.id,
      before: { flag: transaction.flag },
      after: { flag },
      apply: () =>
        tx.transaction.update({
          where: { id: transactionId },
          data: { flag },
        }),
    }),
  );

  revalidateFlagPaths([transaction.accountId]);
}

/**
 * Sets or clears the flag on every selected transaction (the bulk-select
 * bar, #41). The lookup is scoped to budgets this user can access, so an
 * id from someone else's budget is silently dropped, as in
 * `deleteTransactions`. Transfer twins are not pulled in. Only rows whose
 * flag actually changes are written and audited.
 */
export async function setTransactionsFlag(formData: FormData) {
  const transactionIds: unknown = JSON.parse(
    String(formData.get("transactionIds") ?? "[]"),
  );
  if (!Array.isArray(transactionIds) || transactionIds.length === 0) {
    return;
  }
  const flag = flagFrom(formData);

  const user = await getCurrentUser();
  // Only rows whose flag would change. `flag: { not: X }` alone would
  // miss unflagged rows (SQL `NULL <> X` isn't true), hence the OR.
  const changed = await prisma.transaction.findMany({
    where: {
      id: { in: transactionIds.map(String) },
      // A split's lines carry no flag of their own (ADR 0016).
      parentTransactionId: null,
      ...(flag === null
        ? { flag: { not: null } }
        : { OR: [{ flag: null }, { flag: { not: flag } }] }),
      account: { budget: { deleted: false, ...accessibleBudgetWhere(user.id) } },
    },
    select: {
      id: true,
      accountId: true,
      flag: true,
      account: { select: { budgetId: true } },
    },
  });
  if (changed.length === 0) return;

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
        actorId: user.id,
        changes: diffFields({ flag: t.flag }, { flag }),
      })),
    );
  });

  revalidateFlagPaths(changed.map((t) => t.accountId));
}

/**
 * Names (or, with a blank name, un-names) one flag color for the current
 * Budget. Open to the Owner and Collaborators alike. Audited on the Budget
 * as a `flagName.<color>` field diff.
 */
export async function setFlagName(formData: FormData) {
  const color = parseFlagColor(formData.get("color"));
  if (!color) {
    throw new Error("A valid flag color is required");
  }
  const name = normalizeFlagName(formData.get("name"));

  const current = await getCurrentBudget();
  const { user, budget } = await requireBudgetAccess(current.id);
  const key = { budgetId_color: { budgetId: budget.id, color } };
  const existing = await prisma.budgetFlagName.findUnique({
    where: key,
    select: { name: true },
  });
  const before = existing?.name ?? null;
  if (before === name) return;

  await prisma.$transaction((tx) => {
    const field = flagNameAuditField(color);
    return auditedUpdate({
      tx,
      budgetId: budget.id,
      entityType: "BUDGET",
      entityId: budget.id,
      actorId: user.id,
      before: { [field]: before },
      after: { [field]: name },
      apply: () =>
        name === null
          ? tx.budgetFlagName.delete({ where: key })
          : tx.budgetFlagName.upsert({
              where: key,
              create: { budgetId: budget.id, color, name },
              update: { name },
            }),
    });
  });

  revalidateFlagPaths();
}
