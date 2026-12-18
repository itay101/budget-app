// A category's assigned amount for a month, shared by the budget screen's
// server action and the REST API (#286, #285).
//
// Not a "use server" module on purpose: it takes a User object.

import type { User } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireNavigableMonth } from "@/lib/budget";
import { requireCategoryAccess } from "@/lib/authorization";
import { diffFields, recordAuditEntry } from "@/lib/audit";
import { assertNotSystem } from "@/lib/systemCategories";

export type AssignInput = {
  categoryId: string;
  /** The month as the budget screen sends it; checked to be navigable. */
  month: string;
  /** Milliunits. */
  budgeted: number;
};

/**
 * Sets what's assigned to one category in one month. Inflow: Ready to
 * Assign is refused, and so is a month the budget can't show. Returns
 * whether anything changed.
 */
export async function setAssignedAs(actor: User, input: AssignInput): Promise<boolean> {
  const { categoryId, budgeted } = input;
  const { user, budgetId, systemKind } = await requireCategoryAccess(categoryId, actor);
  assertNotSystem(systemKind);
  const month = await requireNavigableMonth(budgetId, input.month);

  const before = await prisma.categoryMonth.findUnique({
    where: { categoryId_month: { categoryId, month } },
    select: { budgeted: true },
  });
  if (before && before.budgeted === budgeted) {
    return false;
  }

  await prisma.$transaction(async (tx) => {
    const categoryMonth = await tx.categoryMonth.upsert({
      where: { categoryId_month: { categoryId, month } },
      create: { categoryId, month, budgeted },
      update: { budgeted },
    });
    await recordAuditEntry(tx, {
      budgetId,
      entityType: "CATEGORY_MONTH",
      entityId: categoryMonth.id,
      action: "updated",
      actorId: user.id,
      changes: diffFields({ budgeted: before?.budgeted ?? 0 }, { budgeted }),
    });
  });
  return true;
}
