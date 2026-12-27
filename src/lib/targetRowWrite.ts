import type { Prisma } from "@prisma/client";
import { auditedCreate, auditedUpdate } from "./audit";
import type { Target } from "./targets";

/**
 * Writing a category's target row for one Budget Month (ADR 0011), shared by
 * the budget page's Set target and the Statement Tool's apply (#344).
 */

export const TARGET_FIELDS = {
  kind: true,
  cadence: true,
  amount: true,
  weekday: true,
  dueDay: true,
  dueDate: true,
} as const;

export type TargetRowContext = { budgetId: string; actorId: string; categoryId: string; month: Date };

export type TargetRowBefore = Target & { id: string };

/** The category's row starting at `month`, if it has one: its id and target fields. */
export function findTargetRow(
  client: Pick<Prisma.TransactionClient, "categoryTarget">,
  categoryId: string,
  month: Date,
): Promise<TargetRowBefore | null> {
  return client.categoryTarget.findUnique({
    where: { categoryId_startMonth: { categoryId, startMonth: month } },
    select: { id: true, ...TARGET_FIELDS },
  });
}

/**
 * Upserts the target row starting at `month` on `tx`, audited (ADR 0002):
 * an update of `before` when the month already has a row, a create
 * otherwise. Earlier months keep their rows.
 */
export async function upsertTargetRow(
  tx: Prisma.TransactionClient,
  { budgetId, actorId, categoryId, month }: TargetRowContext,
  target: Target,
  before: TargetRowBefore | null,
): Promise<void> {
  const audit = { tx, budgetId, entityType: "CATEGORY_TARGET" as const, actorId };
  if (before) {
    const { id, ...beforeFields } = before;
    await auditedUpdate({
      ...audit,
      entityId: id,
      before: beforeFields,
      after: { ...target },
      apply: () => tx.categoryTarget.update({ where: { id }, data: target }),
    });
    return;
  }
  await auditedCreate({
    ...audit,
    apply: () => tx.categoryTarget.create({ data: { categoryId, startMonth: month, ...target } }),
    entityId: (row) => row.id,
    fields: () => ({ categoryId, startMonth: month, ...target }),
  });
}
