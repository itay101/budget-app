import { Prisma, type Budget } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { accessibleBudgetWhere } from "@/lib/authorization";
import { createBudgetFromTemplate } from "@/lib/budget";
import { isCurrencyCode } from "@/lib/currencies";
import { localeFromAcceptLanguage, type Locale } from "@/lib/locale";

/**
 * A User's first Budget (#331, onboarding map #313): instead of a silent
 * "My Budget" in dollars, a User with no accessible Budget answers one
 * small question, language and currency, and gets a ready-made Budget on
 * FIRST_BUDGET_TEMPLATE_ID in that language, with the Getting started
 * checklist (#332) showing.
 */
export const FIRST_BUDGET_TEMPLATE_ID = "minimalist";

/** The name a first Budget gets, in its language. */
export const FIRST_BUDGET_NAMES: Record<Locale, string> = {
  en: "My budget",
  he: "התקציב שלי",
};

export type FirstBudgetDefaults = { locale: Locale; currency: string };

/**
 * What the question starts filled in with, from the browser: Hebrew, or
 * any language tag set in Israel ("en-IL", "ar-IL"), suggests Hebrew and
 * shekels; anything else English and dollars. A saved language wins over
 * the browser's for the language.
 */
export function firstBudgetDefaults({
  acceptLanguage,
  savedLocale,
}: {
  acceptLanguage: string | null | undefined;
  savedLocale?: Locale | null;
}): FirstBudgetDefaults {
  const header = (acceptLanguage ?? "").toLowerCase();
  const israeli = /(^|[,\s])(he|iw)\b/.test(header) || /-il\b/.test(header);
  const browserLocale = localeFromAcceptLanguage(acceptLanguage);
  const locale: Locale = savedLocale ?? (israeli ? "he" : browserLocale ?? "en");
  return { locale, currency: israeli || locale === "he" ? "ILS" : "USD" };
}

/**
 * Makes the User's first Budget, unless they can already reach one (a
 * double submit, or a Collaborator Invite accepted meanwhile): then that
 * Budget is returned and nothing is made. A User the App Admin started
 * over (`startingOver`, ADR 0037) still reaches their archives and
 * shared Budgets, so for them only a Budget of their own that isn't an
 * archive counts.
 */
export async function createFirstBudget(
  userId: string,
  { locale, currency }: FirstBudgetDefaults,
  { startingOver = false }: { startingOver?: boolean } = {},
): Promise<Budget> {
  if (!isCurrencyCode(currency)) throw new Error(`Unknown currency: ${currency}`);
  const where = startingOver
    ? { deleted: false, archivedAt: null, ownerId: userId }
    : { deleted: false, ...accessibleBudgetWhere(userId) };
  const existing = await prisma.budget.findFirst({ where, orderBy: { createdAt: "asc" } });
  if (existing) return existing;

  try {
    return await prisma.$transaction(async (tx) => {
      const created = await createBudgetFromTemplate(tx, {
        name: FIRST_BUDGET_NAMES[locale],
        currency,
        ownerId: userId,
        templateId: FIRST_BUDGET_TEMPLATE_ID,
        locale,
      });
      // A first Budget is the one that shows the Getting started checklist
      // (#332); every other Budget starts with it hidden.
      return tx.budget.update({ where: { id: created.id }, data: { gettingStartedHiddenAt: null } });
    });
  } catch (err) {
    // Two submits can race; the loser hits the (ownerId, currency) unique
    // constraint and uses the winner's Budget.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      const created = await prisma.budget.findFirst({ where, orderBy: { createdAt: "asc" } });
      if (created) return created;
    }
    throw err;
  }
}
