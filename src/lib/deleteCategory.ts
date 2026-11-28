import type { Prisma, PrismaClient } from "@prisma/client";
import {
  auditedDelete,
  auditedUpdate,
  diffFields,
  recordAuditEntry,
} from "@/lib/audit";

type Tx = Prisma.TransactionClient;
/** PrismaClient or an interactive transaction — both expose the same delegates used here. */
type Db = PrismaClient | Tx;

export const PAYMENT_CATEGORY_DELETE =
  "A Payment Category follows its account and can't be deleted";

export const DELETE_NEEDS_REPLACEMENT =
  "This category has transactions, so pick a replacement to move them to";

export const DELETE_INVALID_REPLACEMENT =
  "Pick another category in this budget as the replacement";

type PickerCategory = { id: string; name: string };
type PickerGroup = { id: string; name: string; categories: PickerCategory[] };

/**
 * Groups for the replacement picker: visible categories in their real
 * groups, then a synthetic "Hidden" group (ADR 0012). Inflow: Ready to
 * Assign is already absent from budget category lists; Uncategorized is
 * not a category.
 */
export function buildDeleteReplacementGroups(
  groups: PickerGroup[],
  hiddenCategories: PickerCategory[],
): PickerGroup[] {
  const hiddenIds = new Set(hiddenCategories.map((c) => c.id));
  const visible = groups
    .map((group) => ({
      id: group.id,
      name: group.name,
      categories: group.categories.filter((c) => !hiddenIds.has(c.id)),
    }))
    .filter((group) => group.categories.length > 0);
  if (hiddenCategories.length === 0) return visible;
  return [
    ...visible,
    { id: "__hidden__", name: "Hidden", categories: hiddenCategories },
  ];
}

/** What the confirm dialog needs before the user commits a delete (ADR 0012). */
export type DeleteCategoryPreview = {
  categoryId: string;
  name: string;
  /** Transactions currently pointing at this category. */
  transactionCount: number;
  /** Sum of every CategoryMonth.budgeted on this category, milliunits. */
  assignedMilliunits: number;
  /** Months that have a CategoryMonth row (any budgeted, including 0). */
  assignedMonthCount: number;
};

/**
 * Counts and assignment totals for the delete confirm dialog. Assignments
 * alone never require a replacement — only `transactionCount` does.
 */
export async function previewDeleteCategory(
  db: Db,
  categoryId: string,
): Promise<DeleteCategoryPreview> {
  const category = await db.category.findUniqueOrThrow({
    where: { id: categoryId },
    select: { id: true, name: true },
  });
  const [transactionCount, months] = await Promise.all([
    db.transaction.count({ where: { categoryId } }),
    db.categoryMonth.findMany({
      where: { categoryId },
      select: { budgeted: true },
    }),
  ]);
  return {
    categoryId: category.id,
    name: category.name,
    transactionCount,
    assignedMilliunits: months.reduce((sum, row) => sum + row.budgeted, 0),
    assignedMonthCount: months.length,
  };
}

type DeleteCategoryParams = {
  budgetId: string;
  actorId: string;
  categoryId: string;
  /** Required when the category still has transactions; ignored otherwise. */
  replacementCategoryId: string | null;
};

/**
 * Hard-deletes a category (ADR 0012). With no transactions, its
 * CategoryMonth rows are dropped so assigned money returns to Ready to
 * Assign. With transactions, every one is re-pointed at
 * `replacementCategoryId` and each CategoryMonth is moved onto the
 * replacement (or added into its row for the same month). Targets and
 * snoozes on the deleted category are dropped; the replacement keeps its
 * own. Inflow: Ready to Assign and Payment Categories are refused.
 */
export async function deleteCategoryInTx(
  tx: Tx,
  { budgetId, actorId, categoryId, replacementCategoryId }: DeleteCategoryParams,
): Promise<void> {
  const category = await tx.category.findUniqueOrThrow({
    where: { id: categoryId },
    select: {
      id: true,
      name: true,
      sortOrder: true,
      hidden: true,
      systemKind: true,
      paymentForAccountId: true,
      categoryGroupId: true,
    },
  });

  if (category.systemKind) {
    throw new Error("Inflow: Ready to Assign can't be changed");
  }
  if (category.paymentForAccountId) {
    throw new Error(PAYMENT_CATEGORY_DELETE);
  }

  const transactionCount = await tx.transaction.count({ where: { categoryId } });
  const replacementId =
    transactionCount > 0 ? replacementCategoryId : null;

  if (transactionCount > 0 && !replacementId) {
    throw new Error(DELETE_NEEDS_REPLACEMENT);
  }

  if (replacementId) {
    await assertValidReplacement(tx, {
      budgetId,
      categoryId,
      replacementCategoryId: replacementId,
    });
  }

  if (replacementId) {
    await reassignTransactions(tx, {
      budgetId,
      actorId,
      categoryId,
      replacementCategoryId: replacementId,
    });
    await mergeCategoryMonths(tx, {
      budgetId,
      actorId,
      categoryId,
      replacementCategoryId: replacementId,
    });
  } else {
    await dropCategoryMonths(tx, { budgetId, actorId, categoryId });
  }

  await dropTargetsAndSnoozes(tx, { budgetId, actorId, categoryId });

  await tx.category.delete({ where: { id: categoryId } });
  const changes = {
    ...diffFields(
      {
        name: category.name,
        categoryGroupId: category.categoryGroupId,
        sortOrder: category.sortOrder,
        hidden: category.hidden,
      },
      {},
    ),
    ...(replacementId
      ? { replacementCategoryId: [null, replacementId] as [unknown, unknown] }
      : {}),
  };
  await recordAuditEntry(tx, {
    budgetId,
    entityType: "CATEGORY",
    entityId: categoryId,
    action: "deleted",
    actorId,
    changes,
  });
}

async function assertValidReplacement(
  tx: Tx,
  {
    budgetId,
    categoryId,
    replacementCategoryId,
  }: { budgetId: string; categoryId: string; replacementCategoryId: string },
): Promise<void> {
  if (replacementCategoryId === categoryId) {
    throw new Error(DELETE_INVALID_REPLACEMENT);
  }
  const replacement = await tx.category.findUnique({
    where: { id: replacementCategoryId },
    select: {
      systemKind: true,
      categoryGroup: { select: { budgetId: true } },
    },
  });
  if (
    !replacement ||
    replacement.categoryGroup.budgetId !== budgetId ||
    replacement.systemKind === "READY_TO_ASSIGN"
  ) {
    throw new Error(DELETE_INVALID_REPLACEMENT);
  }
}

async function reassignTransactions(
  tx: Tx,
  {
    budgetId,
    actorId,
    categoryId,
    replacementCategoryId,
  }: {
    budgetId: string;
    actorId: string;
    categoryId: string;
    replacementCategoryId: string;
  },
): Promise<void> {
  const transactions = await tx.transaction.findMany({
    where: { categoryId },
    select: { id: true, categoryId: true },
  });
  for (const transaction of transactions) {
    await auditedUpdate({
      tx,
      budgetId,
      entityType: "TRANSACTION",
      entityId: transaction.id,
      actorId,
      before: { categoryId: transaction.categoryId },
      after: { categoryId: replacementCategoryId },
      apply: () =>
        tx.transaction.update({
          where: { id: transaction.id },
          data: { categoryId: replacementCategoryId },
        }),
    });
  }
}

type CategoryMonthRow = {
  id: string;
  categoryId: string;
  month: Date;
  budgeted: number;
};

async function auditedDeleteCategoryMonth(
  tx: Tx,
  {
    budgetId,
    actorId,
    row,
  }: { budgetId: string; actorId: string; row: CategoryMonthRow },
): Promise<void> {
  await auditedDelete({
    tx,
    budgetId,
    entityType: "CATEGORY_MONTH",
    entityId: row.id,
    actorId,
    before: {
      categoryId: row.categoryId,
      month: row.month,
      budgeted: row.budgeted,
    },
    apply: () => tx.categoryMonth.delete({ where: { id: row.id } }),
  });
}

async function mergeCategoryMonths(
  tx: Tx,
  {
    budgetId,
    actorId,
    categoryId,
    replacementCategoryId,
  }: {
    budgetId: string;
    actorId: string;
    categoryId: string;
    replacementCategoryId: string;
  },
): Promise<void> {
  const months = await tx.categoryMonth.findMany({
    where: { categoryId },
    select: { id: true, categoryId: true, month: true, budgeted: true },
  });
  for (const row of months) {
    const existing = await tx.categoryMonth.findUnique({
      where: {
        categoryId_month: {
          categoryId: replacementCategoryId,
          month: row.month,
        },
      },
      select: { id: true, budgeted: true },
    });
    if (existing) {
      const nextBudgeted = existing.budgeted + row.budgeted;
      await auditedUpdate({
        tx,
        budgetId,
        entityType: "CATEGORY_MONTH",
        entityId: existing.id,
        actorId,
        before: { budgeted: existing.budgeted },
        after: { budgeted: nextBudgeted },
        apply: () =>
          tx.categoryMonth.update({
            where: { id: existing.id },
            data: { budgeted: nextBudgeted },
          }),
      });
      await auditedDeleteCategoryMonth(tx, { budgetId, actorId, row });
    } else {
      await auditedUpdate({
        tx,
        budgetId,
        entityType: "CATEGORY_MONTH",
        entityId: row.id,
        actorId,
        before: { categoryId: row.categoryId },
        after: { categoryId: replacementCategoryId },
        apply: () =>
          tx.categoryMonth.update({
            where: { id: row.id },
            data: { categoryId: replacementCategoryId },
          }),
      });
    }
  }
}

async function dropCategoryMonths(
  tx: Tx,
  {
    budgetId,
    actorId,
    categoryId,
  }: { budgetId: string; actorId: string; categoryId: string },
): Promise<void> {
  const months = await tx.categoryMonth.findMany({
    where: { categoryId },
    select: { id: true, categoryId: true, month: true, budgeted: true },
  });
  for (const row of months) {
    await auditedDeleteCategoryMonth(tx, { budgetId, actorId, row });
  }
}

async function dropTargetsAndSnoozes(
  tx: Tx,
  {
    budgetId,
    actorId,
    categoryId,
  }: { budgetId: string; actorId: string; categoryId: string },
): Promise<void> {
  const [targets, snoozes] = await Promise.all([
    tx.categoryTarget.findMany({
      where: { categoryId },
      select: {
        id: true,
        categoryId: true,
        startMonth: true,
        kind: true,
        cadence: true,
        amount: true,
        weekday: true,
        dueDay: true,
        dueDate: true,
      },
    }),
    tx.categoryTargetSnooze.findMany({
      where: { categoryId },
      select: { id: true, categoryId: true, month: true },
    }),
  ]);
  for (const target of targets) {
    await auditedDelete({
      tx,
      budgetId,
      entityType: "CATEGORY_TARGET",
      entityId: target.id,
      actorId,
      before: {
        categoryId: target.categoryId,
        startMonth: target.startMonth,
        kind: target.kind,
        cadence: target.cadence,
        amount: target.amount,
        weekday: target.weekday,
        dueDay: target.dueDay,
        dueDate: target.dueDate,
      },
      apply: () => tx.categoryTarget.delete({ where: { id: target.id } }),
    });
  }
  for (const snooze of snoozes) {
    await auditedDelete({
      tx,
      budgetId,
      entityType: "CATEGORY_TARGET_SNOOZE",
      entityId: snooze.id,
      actorId,
      before: {
        categoryId: snooze.categoryId,
        month: snooze.month,
      },
      apply: () => tx.categoryTargetSnooze.delete({ where: { id: snooze.id } }),
    });
  }
}
