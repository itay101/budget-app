"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { CURRENT_BUDGET_COOKIE } from "@/lib/budget";
import { isCurrencyCode } from "@/lib/currencies";
import { createFirstBudget, parseStartChoice } from "@/lib/firstBudget";
import { isLocale, LOCALE_COOKIE, LOCALE_COOKIE_OPTIONS } from "@/lib/locale";
import { UserError } from "@/lib/userError";

/**
 * The answer to /start's one question (#331): saves the language on the
 * User (ADR 0018), makes their first Budget in that language and currency,
 * started the way they picked, wizard or blank (ADR 0038,
 * src/lib/firstBudget.ts), and opens it.
 */
export async function startFirstBudget(formData: FormData) {
  const locale = formData.get("locale");
  const currency = String(formData.get("currency") ?? "").trim().toUpperCase();
  if (!isLocale(locale)) throw new Error("locale is required");
  if (!isCurrencyCode(currency)) throw new UserError("currencyRequired");

  const user = await getCurrentUser();
  await prisma.user.update({ where: { id: user.id }, data: { locale } });
  const budget = await createFirstBudget(
    user.id,
    { locale, currency },
    { startingOver: user.startOverAt !== null, start: parseStartChoice(formData.get("start")) },
  );
  // Answered again after the App Admin started them over (ADR 0037).
  if (user.startOverAt) {
    await prisma.user.update({ where: { id: user.id }, data: { startOverAt: null, defaultBudgetId: budget.id } });
  }

  const jar = await cookies();
  jar.set(LOCALE_COOKIE, locale, LOCALE_COOKIE_OPTIONS);
  jar.set(CURRENT_BUDGET_COOKIE, budget.id, { path: "/" });
  redirect("/budget");
}
