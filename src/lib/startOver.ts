import type { User } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { diffFields, recordAuditEntry } from "@/lib/audit";
import { archivedBudgetName } from "@/lib/freshStart";
import { DEFAULT_LOCALE, isLocale } from "@/lib/locale";
import { loadManagedUser } from "@/lib/managedUser";
import type { UserErrorInfo } from "@/lib/userErrorInfo";

export type StartOverResult = { ok: true; archived: number } | { ok: false; error: UserErrorInfo };

/**
 * Starts a User over from the Manage page (#362, ADR 0037): every Budget
 * they own that isn't already an archive becomes one, the way a Fresh
 * Start archives its old Budget (ADR 0030): renamed with "Archived" and
 * today's date in their Locale, kept whole and still readable by its
 * Owner and Collaborators. Nothing is deleted or moved. Then
 * `User.startOverAt` sends them to the start question on their next page,
 * and /start makes them a new Budget with a fresh Getting started
 * checklist.
 *
 * The App Admin may start their own account over (it loses nothing), but
 * not a removed one. Audited as one "archived" BUDGET entry per Budget,
 * with the App Admin as the actor.
 */
export async function startOverUser(
  userId: string,
  admin: Pick<User, "id">,
  now: Date = new Date(),
): Promise<StartOverResult> {
  const loaded = await loadManagedUser(userId, admin, { allowSelf: true });
  if (!loaded.ok) return loaded;
  const user = loaded.user;

  const [owner, budgets] = await Promise.all([
    prisma.user.findUnique({ where: { id: user.id }, select: { locale: true } }),
    prisma.budget.findMany({
      where: { ownerId: user.id, deleted: false, archivedAt: null },
      select: { id: true, name: true },
    }),
  ]);
  const locale = isLocale(owner?.locale) ? owner.locale : DEFAULT_LOCALE;

  await prisma.$transaction(async (tx) => {
    for (const budget of budgets) {
      const archivedName = archivedBudgetName(budget.name, now, locale);
      await tx.budget.update({ where: { id: budget.id }, data: { name: archivedName, archivedAt: now } });
      await recordAuditEntry(tx, {
        budgetId: budget.id,
        entityType: "BUDGET",
        entityId: budget.id,
        action: "archived",
        actorId: admin.id,
        changes: diffFields(
          { name: budget.name, archivedAt: null, startedOver: false },
          { name: archivedName, archivedAt: now, startedOver: true },
        ),
      });
    }
    await tx.user.update({ where: { id: user.id }, data: { startOverAt: now, defaultBudgetId: null } });
  });
  return { ok: true, archived: budgets.length };
}
