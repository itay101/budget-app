import type { Prisma } from "@prisma/client";
import { auditedCreate } from "@/lib/audit";
import { findTargetRow, upsertTargetRow } from "@/lib/targetRowWrite";
import { categoryNameKey } from "@/lib/statementPlan";
import type { ApplyCategory, ApplyPlan } from "@/lib/statementApply";
import { effectiveTarget, type Target } from "@/lib/targets";

/** What applying a plan did, for the review step's summary. */
export type AppliedPlan = {
  categoriesAdded: number;
  targetsSet: number;
  /** Categories the Budget already had whose target was left as it was. */
  targetsKept: number;
};

type Ctx = { tx: Prisma.TransactionClient; budgetId: string; actorId: string; month: Date };

type Slot = { id: string; nextOrder: number };

type Lookup = {
  groups: Map<string, Slot>;
  categories: Map<string, string>;
  nextGroupOrder: number;
};

/** The Budget's ordinary groups and categories, keyed by categoryNameKey. */
async function loadLookup({ tx, budgetId }: Ctx): Promise<Lookup> {
  const groups = await tx.categoryGroup.findMany({
    where: { budgetId, systemKind: null },
    select: { id: true, name: true, sortOrder: true, categories: { select: { id: true, name: true, sortOrder: true, systemKind: true, paymentForAccountId: true } } },
    orderBy: { sortOrder: "asc" },
  });
  const lookup: Lookup = { groups: new Map(), categories: new Map(), nextGroupOrder: 0 };
  for (const group of groups) {
    const nextOrder = Math.max(-1, ...group.categories.map((c) => c.sortOrder)) + 1;
    if (!lookup.groups.has(categoryNameKey(group.name))) lookup.groups.set(categoryNameKey(group.name), { id: group.id, nextOrder });
    lookup.nextGroupOrder = Math.max(lookup.nextGroupOrder, group.sortOrder + 1);
    for (const category of group.categories) {
      const key = categoryNameKey(category.name);
      if (!category.systemKind && !category.paymentForAccountId && !lookup.categories.has(key)) lookup.categories.set(key, category.id);
    }
  }
  return lookup;
}

/** The group named `name`, added after every other group when the Budget hasn't one. */
async function groupSlot(ctx: Ctx, lookup: Lookup, name: string): Promise<Slot> {
  const key = categoryNameKey(name);
  const found = lookup.groups.get(key);
  if (found) return found;
  const sortOrder = lookup.nextGroupOrder++;
  const group = await auditedCreate({
    tx: ctx.tx,
    budgetId: ctx.budgetId,
    entityType: "CATEGORY_GROUP",
    actorId: ctx.actorId,
    apply: () => ctx.tx.categoryGroup.create({ data: { budgetId: ctx.budgetId, name, sortOrder } }),
    entityId: (g) => g.id,
    fields: () => ({ name, sortOrder }),
  });
  const slot = { id: group.id, nextOrder: 0 };
  lookup.groups.set(key, slot);
  return slot;
}

async function addCategory(ctx: Ctx, slot: Slot, name: string): Promise<string> {
  const sortOrder = slot.nextOrder++;
  const category = await auditedCreate({
    tx: ctx.tx,
    budgetId: ctx.budgetId,
    entityType: "CATEGORY",
    actorId: ctx.actorId,
    apply: () => ctx.tx.category.create({ data: { categoryGroupId: slot.id, name, sortOrder } }),
    entityId: (c) => c.id,
    fields: () => ({ categoryGroupId: slot.id, name, sortOrder }),
  });
  return category.id;
}

/** The target applying to the category in the plan's month, if any (ADR 0011). */
async function targetNow({ tx, month }: Ctx, categoryId: string): Promise<Target | null> {
  const rows = await tx.categoryTarget.findMany({
    where: { categoryId, startMonth: { lte: month } },
    orderBy: { startMonth: "desc" },
    take: 1,
  });
  return effectiveTarget(rows, month);
}

/** Writes the target row starting this month (ADR 0011), audited: an update if the month already has one. */
async function writeTarget(ctx: Ctx, categoryId: string, target: Target) {
  const before = await findTargetRow(ctx.tx, categoryId, ctx.month);
  await upsertTargetRow(ctx.tx, { budgetId: ctx.budgetId, actorId: ctx.actorId, categoryId, month: ctx.month }, target, before);
}

/**
 * One kept category: matched by name to one the Budget has (any group),
 * whose target is set only when it has none this month or the user ticked
 * to replace it; otherwise added to its group, with its target.
 */
async function applyCategory(ctx: Ctx, lookup: Lookup, groupName: string, category: ApplyCategory, result: AppliedPlan) {
  const key = categoryNameKey(category.name);
  const existingId = lookup.categories.get(key);
  if (existingId) {
    if (!category.replaceTarget && (await targetNow(ctx, existingId))) {
      result.targetsKept++;
      return;
    }
    await writeTarget(ctx, existingId, category.target);
    result.targetsSet++;
    return;
  }
  const id = await addCategory(ctx, await groupSlot(ctx, lookup, groupName), category.name);
  lookup.categories.set(key, id);
  result.categoriesAdded++;
  await writeTarget(ctx, id, category.target);
  result.targetsSet++;
}

/**
 * Applies the Statement Tool's reviewed plan (#344, docs/adr/0031) on the
 * caller's `tx`: add only. It never deletes or renames a group or category;
 * a name the Budget already has is used, not duplicated; targets start in
 * `month`. Every write is audited (ADR 0002). Not a server action: the
 * caller authorizes the Budget and the actor first.
 */
export async function applyPlanRecords(
  tx: Prisma.TransactionClient,
  input: { budgetId: string; actorId: string; month: Date; plan: ApplyPlan },
): Promise<AppliedPlan> {
  const ctx: Ctx = { tx, budgetId: input.budgetId, actorId: input.actorId, month: input.month };
  const lookup = await loadLookup(ctx);
  const result: AppliedPlan = { categoriesAdded: 0, targetsSet: 0, targetsKept: 0 };
  for (const group of input.plan.groups) {
    for (const category of group.categories) await applyCategory(ctx, lookup, group.name, category, result);
  }
  return result;
}
