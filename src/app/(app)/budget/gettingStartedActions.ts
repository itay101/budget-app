"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { requireBudgetAccess, requireBudgetOwnership } from "@/lib/authorization";
import { auditedUpdate } from "@/lib/audit";
import { isCurrencyCode } from "@/lib/currencies";
import { hideGettingStarted } from "@/lib/gettingStarted";
import { isLocale, LOCALE_COOKIE, LOCALE_COOKIE_OPTIONS } from "@/lib/locale";
import { UserError } from "@/lib/userError";

/** Hide on the Getting started checklist (#332): it doesn't come back. */
export async function hideGettingStartedAction(formData: FormData): Promise<void> {
  const budgetId = String(formData.get("budgetId") ?? "");
  if (!budgetId) throw new Error("budgetId is required");
  await requireBudgetAccess(budgetId);
  await hideGettingStarted(budgetId);
  revalidatePath("/budget");
}

/**
 * The checklist's Change sheet (#332): the Budget's name and currency,
 * and the person's language. Owner only, like renaming a Budget. The
 * currency can change only while the Budget has no accounts, since every
 * amount after that is in the old currency, and only to one that none of
 * the owner's other open Budgets uses (one Budget per currency). The
 * template can't be swapped here: its categories are the person's to
 * rename on the budget page from the start.
 */
export async function updateBudgetSetup(formData: FormData): Promise<void> {
  const budgetId = String(formData.get("budgetId") ?? "");
  if (!budgetId) throw new Error("budgetId is required");
  const name = String(formData.get("name") ?? "").trim();
  const currency = String(formData.get("currency") ?? "").trim().toUpperCase();
  const locale = formData.get("locale");
  if (!name) throw new UserError("budgetNameRequired");
  if (!isCurrencyCode(currency)) throw new UserError("currencyRequired");

  const { user, budget } = await requireBudgetOwnership(budgetId);

  if (currency !== budget.currency) {
    const accounts = await prisma.account.count({ where: { budgetId } });
    if (accounts > 0) throw new UserError("currencyLockedByAccounts");
    const other = await prisma.budget.findFirst({
      where: { ownerId: user.id, currency, deleted: false, archivedAt: null, NOT: { id: budgetId } },
      select: { name: true },
    });
    if (other) throw new UserError("currencyInUse", { name: other.name, currency });
  }

  if (name !== budget.name || currency !== budget.currency) {
    await prisma.$transaction((tx) =>
      auditedUpdate({
        tx,
        budgetId,
        entityType: "BUDGET",
        entityId: budgetId,
        actorId: user.id,
        before: { name: budget.name, currency: budget.currency },
        after: { name, currency },
        apply: () => tx.budget.update({ where: { id: budgetId }, data: { name, currency } }),
      }),
    );
  }

  // The language is the person's own, as in Settings (ADR 0018).
  if (isLocale(locale) && locale !== user.locale) {
    await prisma.user.update({ where: { id: user.id }, data: { locale } });
    (await cookies()).set(LOCALE_COOKIE, locale, LOCALE_COOKIE_OPTIONS);
  }

  revalidatePath("/", "layout");
}
