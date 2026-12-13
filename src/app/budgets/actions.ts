"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  CURRENT_BUDGET_COOKIE,
  createBudgetFromTemplate,
  getCurrentBudget,
  softDeleteBudget,
} from "@/lib/budget";
import { isCurrencyCode } from "@/lib/currencies";
import { getBudgetTemplate } from "@/lib/budgetTemplates";
import { DEFAULT_LOCALE, isLocale } from "@/lib/locale";
import { getCurrentUser } from "@/lib/auth";
import { requireBudgetAccess, requireBudgetOwnership } from "@/lib/authorization";
import { revokeInvite } from "@/lib/invites";
import { auditedUpdate } from "@/lib/audit";

/**
 * Opens a new budget, owned by the signed-in user, in the given currency,
 * and switches to it. One budget per currency *per owner* — this is the
 * primary guard (a friendly error before ever touching the database),
 * backed by the `(ownerId, currency)` unique constraint for the race
 * where two requests from the same owner create the same currency at
 * once. The budget is seeded from the chosen BudgetTemplate (or left
 * empty for Blank) in the same transaction.
 */
export async function createBudget(formData: FormData) {
  const name = String(formData.get("name") ?? "").trim();
  const currency = String(formData.get("currency") ?? "")
    .trim()
    .toUpperCase();

  if (!name) {
    throw new Error("Budget name is required");
  }
  if (!isCurrencyCode(currency)) {
    throw new Error("Choose a currency");
  }
  const templateId = String(formData.get("template") ?? "");
  if (!getBudgetTemplate(templateId)) {
    throw new Error("Choose how the budget starts");
  }
  // The Locale the template was previewed in, so the budget starts with
  // the category names the picker showed (#199).
  const requestedLocale = formData.get("locale");
  const locale = isLocale(requestedLocale) ? requestedLocale : DEFAULT_LOCALE;

  const user = await getCurrentUser();

  const existing = await prisma.budget.findFirst({
    where: { currency, deleted: false, ownerId: user.id },
  });
  if (existing) {
    throw new Error(
      `"${existing.name}" already uses ${currency} — each currency can only be open in one of your budgets.`,
    );
  }

  let budget;
  try {
    budget = await prisma.$transaction((tx) =>
      createBudgetFromTemplate(tx, { name, currency, ownerId: user.id, templateId, locale }),
    );
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw new Error(`A budget for ${currency} already exists.`);
    }
    throw err;
  }

  (await cookies()).set(CURRENT_BUDGET_COOKIE, budget.id, { path: "/" });
  revalidatePath("/", "layout");
}

/**
 * Renames a budget. The currency isn't editable here — it's fixed for a
 * budget's lifetime by the uniqueness guard in createBudget.
 *
 * Owner-only, same as deleteBudget below: renaming/deleting are budget-
 * identity operations, distinct from the "read and edit accounts/
 * categories/transactions" access a Collaborator has (CONTEXT.md).
 */
export async function renameBudget(formData: FormData) {
  const budgetId = String(formData.get("budgetId") ?? "");
  const name = String(formData.get("name") ?? "").trim();

  if (!budgetId) {
    throw new Error("budgetId is required");
  }
  if (!name) {
    throw new Error("Budget name is required");
  }

  const { user, budget } = await requireBudgetOwnership(budgetId);
  if (name === budget.name) {
    return;
  }

  await prisma.$transaction((tx) =>
    auditedUpdate({
      tx,
      budgetId,
      entityType: "BUDGET",
      entityId: budgetId,
      actorId: user.id,
      before: { name: budget.name },
      after: { name },
      apply: () => tx.budget.update({ where: { id: budgetId }, data: { name } }),
    }),
  );

  revalidatePath("/", "layout");
}

/** Switches which budget the app renders against — any budget this user
 * can access (owns or collaborates on). */
export async function switchBudget(formData: FormData) {
  const budgetId = String(formData.get("budgetId") ?? "");
  if (!budgetId) {
    throw new Error("budgetId is required");
  }

  const { budget } = await requireBudgetAccess(budgetId);

  (await cookies()).set(CURRENT_BUDGET_COOKIE, budget.id, { path: "/" });
  revalidatePath("/", "layout");
}

/**
 * Sets, or with an empty `budgetId` clears, the signed-in user's default
 * Budget (#189): the one getCurrentBudget lands them on when there's no
 * current-budget cookie. Any budget they can access (owned or
 * collaborated) qualifies. Setting a default doesn't switch budgets, and
 * switching doesn't change the default either. Without a cookie (right
 * after signing in, or on a new device) the current budget *is* the
 * fallback, so it's pinned in the cookie first. Otherwise the page would
 * jump to the new default as soon as it re-renders. A per-user preference,
 * not budget data, so it writes no AuditEntry.
 */
export async function setDefaultBudget(formData: FormData) {
  const budgetId = String(formData.get("budgetId") ?? "");
  const user = await getCurrentUser();

  if (budgetId) {
    await requireBudgetAccess(budgetId, user);
  }

  const cookieStore = await cookies();
  if (!cookieStore.get(CURRENT_BUDGET_COOKIE)) {
    const current = await getCurrentBudget();
    cookieStore.set(CURRENT_BUDGET_COOKIE, current.id, { path: "/" });
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { defaultBudgetId: budgetId || null },
  });
  revalidatePath("/", "layout");
}

/**
 * Soft-deletes a budget — marks it `deleted` and closes every one of its
 * accounts (so they drop out of the open-accounts totals and move to the
 * sidebar's "Closed" section), but doesn't remove anything from the
 * database. That's left to a future cleanup job; until then the data is
 * just inaccessible through the app, the same way a deleted budget's
 * currency becomes available again for a new budget (see the partial
 * unique index in prisma/schema.prisma) without the old row actually
 * going away.
 *
 * Deliberately hard to trigger by accident: the caller must submit the
 * budget's exact current name as `confirmName`, mirroring the "type the
 * name to confirm" pattern for destructive actions elsewhere (GitHub repo
 * deletion, etc.) — enforced here, not just in the UI, since this is a
 * server action any client could call directly.
 *
 * Owner-only (CONTEXT.md: deleting the Budget is one of the Owner's
 * exclusive rights) — a Collaborator gets the same "Budget not found" a
 * stranger would, per requireBudgetOwnership's doc comment.
 *
 * Revokes the budget's pending Invites before soft-deleting it, the same
 * way account deactivation's auto-delete does (src/app/auth/actions.ts) —
 * softDeleteBudget itself deliberately leaves that to its callers.
 */
export async function deleteBudget(formData: FormData) {
  const budgetId = String(formData.get("budgetId") ?? "");
  const confirmName = String(formData.get("confirmName") ?? "").trim();

  if (!budgetId) {
    throw new Error("budgetId is required");
  }

  const { user, budget } = await requireBudgetOwnership(budgetId);
  if (confirmName !== budget.name) {
    throw new Error("Typed name doesn't match the budget's name");
  }

  const invites = await prisma.invite.findMany({ where: { budgetId } });
  for (const invite of invites) {
    await revokeInvite(invite, user.id);
  }

  await softDeleteBudget(budgetId, user.id);

  const cookieStore = await cookies();
  if (cookieStore.get(CURRENT_BUDGET_COOKIE)?.value === budgetId) {
    cookieStore.delete(CURRENT_BUDGET_COOKIE);
  }

  revalidatePath("/", "layout");
}
