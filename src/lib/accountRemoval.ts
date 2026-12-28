import type { User } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { createAdminClient } from "@/lib/supabase/admin";
import { softDeleteBudget } from "@/lib/budget";
import { revokeInvite } from "@/lib/invites";
import { diffFields, recordAuditEntries } from "@/lib/audit";
import { loadManagedUser } from "@/lib/managedUser";
import type { UserErrorInfo } from "@/lib/userErrorInfo";

export type DeactivateResult = { ok: true } | { ok: false; blockingBudgetName: string };

/**
 * Removes a User's account (ADR 0004, ADR 0005): the User row is
 * deactivated, never removed, and the underlying Supabase credentials
 * are truly deleted, so they can't sign in again. Shared by "Delete your
 * account" (the User themselves) and the App Admin's Remove on the Manage
 * page (#361, ADR 0036); `actorId` is whoever did it, for the AuditEntries.
 *
 * Refused while the User owns any Budget that still has Collaborators,
 * checked exactly the way the DB-level backstop (`before_user_deactivated`,
 * prisma/migrations/20260913120000_add_auth_and_sharing) does, deleted
 * budgets included, so this pre-check and that trigger never disagree.
 * Budgets they own outright are soft-deleted with their pending Invites
 * revoked; their collaborations elsewhere are dropped the way leaving a
 * Budget drops one.
 *
 * The local deactivation commits before the Supabase call: if that call
 * then fails, the User is left deactivated with credentials that still
 * exist (the error is thrown, and doing it again finishes the job),
 * rather than the reverse.
 */
export async function deactivateUser(
  user: Pick<User, "id">,
  actorId: string,
  now: Date = new Date(),
): Promise<DeactivateResult> {
  const blockingBudget = await prisma.budget.findFirst({
    where: { ownerId: user.id, memberships: { some: {} } },
    select: { name: true },
  });
  if (blockingBudget) return { ok: false, blockingBudgetName: blockingBudget.name };

  const ownedBudgets = await prisma.budget.findMany({
    where: { ownerId: user.id, deleted: false },
    select: { id: true },
  });
  for (const budget of ownedBudgets) {
    const invites = await prisma.invite.findMany({ where: { budgetId: budget.id } });
    for (const invite of invites) {
      await revokeInvite(invite, actorId);
    }
    await softDeleteBudget(budget.id, actorId);
  }

  const memberships = await prisma.budgetMembership.findMany({
    where: { userId: user.id },
    select: { id: true, budgetId: true },
  });

  await prisma.$transaction(async (tx) => {
    await tx.budgetMembership.deleteMany({ where: { userId: user.id } });
    await recordAuditEntries(
      tx,
      memberships.map((membership) => ({
        budgetId: membership.budgetId,
        entityType: "BUDGET_MEMBERSHIP" as const,
        entityId: membership.id,
        action: "collaborator removed",
        actorId,
        changes: diffFields({ userId: user.id }, {}),
      })),
    );
    await tx.user.update({ where: { id: user.id }, data: { deactivatedAt: now } });
  });

  const { error } = await createAdminClient().auth.admin.deleteUser(user.id);
  if (error) {
    throw new Error(`Failed to delete account credentials: ${error.message}`);
  }
  return { ok: true };
}

export type RemoveResult = { ok: true } | { ok: false; error: UserErrorInfo };

/**
 * The App Admin's Remove on the Manage page (#361, ADR 0036): the same
 * removal as "Delete your account", acted on another User. The refusal for
 * a Budget with Collaborators names no Budget, since the App Admin sees no
 * Budget names (ADR 0034).
 */
export async function removeUser(userId: string, admin: Pick<User, "id">): Promise<RemoveResult> {
  const loaded = await loadManagedUser(userId, admin);
  if (!loaded.ok) return loaded;
  const result = await deactivateUser(loaded.user, admin.id);
  if (!result.ok) return { ok: false, error: { key: "userOwnsSharedBudget", values: { email: loaded.user.email } } };
  return { ok: true };
}
