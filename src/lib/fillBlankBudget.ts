import type { Prisma } from "@prisma/client";
import { getBudgetTemplate } from "@/lib/budgetTemplates";
import { localizeTemplateGroups } from "@/lib/budgetTemplateTranslations";
import { seedCategoryGroups } from "@/lib/defaultCategories";
import type { Locale } from "@/lib/locale";
import { UserError } from "@/lib/userError";

/**
 * Fills a blank Budget from the template gallery (#371, ADR 0040): the
 * owner started blank (ADR 0038) but wanted the gallery kept. Seeds the
 * template's groups and categories, in `locale`, the same way a new
 * Budget is seeded (audited, ADR 0002). Only a Budget with no ordinary
 * category group takes one, so a template is never mixed into categories
 * someone built; the Credit Card Payments group and Inflow don't count.
 * Runs on the caller's `tx`, after the caller has checked access.
 */
export async function fillBlankBudget(
  tx: Prisma.TransactionClient,
  { budgetId, actorId, templateId, locale }: { budgetId: string; actorId: string; templateId: string; locale: Locale },
): Promise<void> {
  const template = getBudgetTemplate(templateId);
  if (!template || template.groups.length === 0) throw new UserError("templateRequired");
  const existing = await tx.categoryGroup.count({ where: { budgetId, systemKind: null } });
  if (existing > 0) throw new UserError("budgetNotBlank");
  await seedCategoryGroups(tx, { budgetId, actorId, groups: localizeTemplateGroups(template.groups, locale) });
}
