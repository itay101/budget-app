"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireBudgetAccess, requirePayeeAccess } from "@/lib/authorization";
import { auditedDelete, auditedUpdate, diffFields, recordAuditEntries } from "@/lib/audit";
import { findPayeeNameClash, isLockedPayeeName, planCombine } from "@/lib/payeeManagement";
import { UserError } from "@/lib/userError";
import { parseTransferPayeeName, TRANSFER_PAYEE_PREFIX } from "@/lib/transfers";

/**
 * Manage Payees (#274, ADR 0020): rename, Combine, hide and delete. Every
 * write is audited (ADR 0002) and none moves an amount, so no balance,
 * Available or Ready to Assign changes.
 */

/** A payee's name shows on every screen that lists transactions, so a
 * change here refreshes the whole app rather than a list of paths. */
function revalidatePayeeViews() {
  revalidatePath("/", "layout");
}

function assertNotLocked(name: string) {
  if (isLockedPayeeName(name)) throw new UserError("payeeLocked", { name });
}

export type RenamePayeeResult = { clashWith: { id: string; name: string } } | undefined;

/**
 * Renames a payee. Refuses a built-in payee or a built-in name. When
 * another payee already has the name (trimmed, any case), nothing changes
 * and that payee comes back as `clashWith`, so the page can offer to
 * Combine the two instead of making a second payee of the same name.
 */
export async function renamePayee(formData: FormData): Promise<RenamePayeeResult> {
  const payeeId = String(formData.get("payeeId") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  if (!payeeId) throw new Error("payeeId is required");
  if (!name) throw new UserError("payeeNameRequired");

  const { user, budgetId, name: oldName } = await requirePayeeAccess(payeeId);
  assertNotLocked(oldName);
  if (isLockedPayeeName(name)) throw new UserError("payeeNameReserved", { name });
  if (parseTransferPayeeName(name)) {
    throw new UserError("payeeNameTransfer", { prefix: TRANSFER_PAYEE_PREFIX.trim() });
  }
  if (name === oldName) return undefined;

  const payees = await prisma.payee.findMany({
    where: { budgetId },
    select: { id: true, name: true },
  });
  const clash = findPayeeNameClash(payees, payeeId, name);
  if (clash) return { clashWith: clash };

  await prisma.$transaction((tx) =>
    auditedUpdate({
      tx,
      budgetId,
      entityType: "PAYEE",
      entityId: payeeId,
      actorId: user.id,
      before: { name: oldName },
      after: { name },
      apply: () => tx.payee.update({ where: { id: payeeId }, data: { name } }),
    }),
  );
  revalidatePayeeViews();
  return undefined;
}

/** Hides a payee from the payee suggestions, or shows it again. */
export async function setPayeeHidden(formData: FormData): Promise<void> {
  const payeeId = String(formData.get("payeeId") ?? "");
  const hiddenField = String(formData.get("hidden") ?? "");
  if (!payeeId) throw new Error("payeeId is required");
  if (hiddenField !== "true" && hiddenField !== "false") throw new Error("hidden must be true or false");
  const hidden = hiddenField === "true";

  const { user, budgetId, name, hidden: wasHidden } = await requirePayeeAccess(payeeId);
  assertNotLocked(name);
  if (hidden === wasHidden) return;

  await prisma.$transaction((tx) =>
    auditedUpdate({
      tx,
      budgetId,
      entityType: "PAYEE",
      entityId: payeeId,
      actorId: user.id,
      before: { hidden: wasHidden },
      after: { hidden },
      apply: () => tx.payee.update({ where: { id: payeeId }, data: { hidden } }),
    }),
  );
  revalidatePayeeViews();
}

/**
 * Combines payees (ADR 0020): every Transaction (split lines included),
 * Scheduled Transaction and Payee Rename Rule (ADR 0021) of the chosen
 * payees moves to the kept one, and the others are deleted. One audit
 * entry per moved row, and one per removed payee naming the payee it went
 * into. Rules can't clash on the kept payee: no two rules of a Budget
 * share a kind and text.
 */
export async function combinePayees(formData: FormData): Promise<void> {
  const budgetId = String(formData.get("budgetId") ?? "");
  const keepPayeeId = String(formData.get("keepPayeeId") ?? "");
  const payeeIds: unknown = JSON.parse(String(formData.get("payeeIds") ?? "null"));
  if (!budgetId || !keepPayeeId) throw new Error("budgetId and keepPayeeId are required");
  if (!Array.isArray(payeeIds) || !payeeIds.every((id) => typeof id === "string")) {
    throw new Error("payeeIds must be a list of ids");
  }

  const { user } = await requireBudgetAccess(budgetId);

  await prisma.$transaction(async (tx) => {
    const payees = await tx.payee.findMany({
      where: { budgetId, id: { in: payeeIds } },
      select: { id: true, name: true },
    });
    const plan = planCombine(payees, keepPayeeId, payeeIds);
    if (!plan.ok) {
      if (plan.reason === "notFound") throw new UserError("payeeNotFound");
      if (plan.reason === "locked") throw new UserError("payeeCombineLocked");
      throw new UserError("payeeCombineTooFew");
    }
    const { keep, removed } = plan;
    const removedIds = removed.map((payee) => payee.id);

    const [transactions, schedules, rules] = await Promise.all([
      tx.transaction.findMany({
        where: { payeeId: { in: removedIds } },
        select: { id: true, payeeId: true },
      }),
      tx.scheduledTransaction.findMany({
        where: { budgetId, payeeId: { in: removedIds } },
        select: { id: true, payeeId: true },
      }),
      tx.payeeRenameRule.findMany({
        where: { budgetId, payeeId: { in: removedIds } },
        select: { id: true, payeeId: true },
      }),
    ]);

    await tx.transaction.updateMany({
      where: { id: { in: transactions.map((row) => row.id) } },
      data: { payeeId: keep.id },
    });
    await tx.scheduledTransaction.updateMany({
      where: { id: { in: schedules.map((row) => row.id) } },
      data: { payeeId: keep.id },
    });
    // ADR 0021: the removed payees' rename rules now pick the kept payee.
    await tx.payeeRenameRule.updateMany({
      where: { id: { in: rules.map((row) => row.id) } },
      data: { payeeId: keep.id },
    });
    await tx.payee.deleteMany({ where: { budgetId, id: { in: removedIds } } });

    await recordAuditEntries(tx, [
      ...transactions.map((row) => ({
        budgetId,
        entityType: "TRANSACTION" as const,
        entityId: row.id,
        action: "updated",
        actorId: user.id,
        changes: diffFields({ payeeId: row.payeeId }, { payeeId: keep.id }),
      })),
      ...schedules.map((row) => ({
        budgetId,
        entityType: "SCHEDULED_TRANSACTION" as const,
        entityId: row.id,
        action: "updated",
        actorId: user.id,
        changes: diffFields({ payeeId: row.payeeId }, { payeeId: keep.id }),
      })),
      ...rules.map((row) => ({
        budgetId,
        entityType: "PAYEE_RENAME_RULE" as const,
        entityId: row.id,
        action: "updated",
        actorId: user.id,
        changes: diffFields({ payeeId: row.payeeId }, { payeeId: keep.id }),
      })),
      ...removed.map((payee) => ({
        budgetId,
        entityType: "PAYEE" as const,
        entityId: payee.id,
        action: "combined",
        actorId: user.id,
        changes: diffFields(
          { name: payee.name, combinedIntoPayeeId: null },
          { name: null, combinedIntoPayeeId: keep.id },
        ),
      })),
    ]);
  });
  revalidatePayeeViews();
}

/**
 * Deletes a payee that no transaction or Scheduled Transaction uses, with
 * its Payee Rename Rules (ADR 0021). One that is used is Combined or
 * Hidden instead, so a delete never leaves a transaction without its payee.
 */
export async function deletePayee(formData: FormData): Promise<void> {
  const payeeId = String(formData.get("payeeId") ?? "");
  if (!payeeId) throw new Error("payeeId is required");

  const { user, budgetId, name, hidden } = await requirePayeeAccess(payeeId);
  assertNotLocked(name);

  await prisma.$transaction(async (tx) => {
    const [transactionCount, scheduleCount] = await Promise.all([
      tx.transaction.count({ where: { payeeId } }),
      tx.scheduledTransaction.count({ where: { payeeId } }),
    ]);
    if (transactionCount + scheduleCount > 0) throw new UserError("payeeInUse", { name });
    // ADR 0021: its rename rules go with it, each audited on its own.
    const rules = await tx.payeeRenameRule.findMany({
      where: { payeeId },
      select: { id: true, kind: true, text: true },
    });
    await tx.payeeRenameRule.deleteMany({ where: { payeeId } });
    await recordAuditEntries(
      tx,
      rules.map((rule) => ({
        budgetId,
        entityType: "PAYEE_RENAME_RULE" as const,
        entityId: rule.id,
        action: "deleted",
        actorId: user.id,
        changes: diffFields({ payeeId, kind: rule.kind, text: rule.text }, {}),
      })),
    );
    await auditedDelete({
      tx,
      budgetId,
      entityType: "PAYEE",
      entityId: payeeId,
      actorId: user.id,
      before: { name, hidden },
      apply: () => tx.payee.delete({ where: { id: payeeId } }),
    });
  });
  revalidatePayeeViews();
}
