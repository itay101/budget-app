"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireBudgetAccess } from "@/lib/authorization";
import { fillBlankBudget } from "@/lib/fillBlankBudget";
import { DEFAULT_LOCALE, isLocale } from "@/lib/locale";

/**
 * The blank budget's "Choose from the gallery" (#371, ADR 0040): seeds the
 * picked template into the Budget, in the Locale the gallery previewed it
 * in. Owners and Collaborators can, like adding a category group.
 */
export async function applyBudgetTemplate(formData: FormData): Promise<void> {
  const { user, budget } = await requireBudgetAccess(String(formData.get("budgetId") ?? ""));
  const requested = formData.get("locale");
  const locale = isLocale(requested) ? requested : DEFAULT_LOCALE;
  await prisma.$transaction((tx) =>
    fillBlankBudget(tx, {
      budgetId: budget.id,
      actorId: user.id,
      templateId: String(formData.get("template") ?? ""),
      locale,
    }),
  );
  revalidatePath("/budget");
}
