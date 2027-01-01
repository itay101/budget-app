import { Prisma, type Budget } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { accessibleBudgetWhere } from "@/lib/authorization";
import { createBudgetFromTemplate } from "@/lib/budget";
import { isCurrencyCode } from "@/lib/currencies";
import { localeFromAcceptLanguage, type Locale } from "@/lib/locale";

/**
 * A User's first Budget (#331, onboarding map #313): instead of a silent
 * "My Budget" in dollars, a User with no accessible Budget answers one
 * small question, language and currency, then picks how to start (#368,
 * ADR 0038): the wizard gives a ready-made Budget on FIRST_BUDGET_TEMPLATE_ID
 * in that language, with the Getting started checklist (#332) showing; a
 * blank start gives an empty Budget with no categories and no checklist.
 */
export const FIRST_BUDGET_TEMPLATE_ID = "minimalist";

/** The template a blank first Budget is made on: no categories. */
export const BLANK_TEMPLATE_ID = "blank";

/**
 * How the first Budget starts (#368, ADR 0038): "wizard" sets it up from a
 * bank statement, with the Getting started checklist showing; "blank" is
 * an empty Budget with no categories and the checklist hidden.
 */
export type StartChoice = "wizard" | "blank";

/** The start choice from /start's form; anything but "blank" is the wizard, the preselected choice. */
export function parseStartChoice(value: unknown): StartChoice {
  return value === "blank" ? "blank" : "wizard";
}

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
  { startingOver = false, start = "wizard" }: { startingOver?: boolean; start?: StartChoice } = {},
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
        templateId: start === "blank" ? BLANK_TEMPLATE_ID : FIRST_BUDGET_TEMPLATE_ID,
        locale,
      });
      // A blank start is "something clean" (ADR 0038): no checklist, which
      // every Budget starts hidden.
      if (start === "blank") return created;
      // A wizard first Budget is the one that shows the Getting started
      // checklist (#332).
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
