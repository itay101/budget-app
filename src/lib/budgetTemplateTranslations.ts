import type { CategoryGroupSeed } from "./defaultCategories";
import type { Locale } from "./locale";
import he from "./budgetTemplates.he.json";

/**
 * Template group and category names in each non-English Locale (#199),
 * keyed by the English name without its emoji. BUDGET_TEMPLATES stays
 * the English source; a name with no entry (the Household list, which is
 * already Hebrew) keeps its own wording.
 */
export const TEMPLATE_NAME_TRANSLATIONS: Partial<Record<Locale, Readonly<Record<string, string>>>> =
  { he };

const EMOJI = "[\\p{Extended_Pictographic}\\p{Emoji_Modifier}\\u200d\\ufe0f\\s]*";
const NAME_PARTS = new RegExp(`^(${EMOJI})(.*?)(${EMOJI})$`, "su");

/** A template name's emoji prefix, its words, and its emoji suffix. */
export function splitTemplateName(name: string): { prefix: string; words: string; suffix: string } {
  const [, prefix = "", words = name, suffix = ""] = NAME_PARTS.exec(name) ?? [];
  return { prefix, words, suffix };
}

/** One group or category name in `locale`, keeping its emoji in place. */
export function translateTemplateName(name: string, locale: Locale): string {
  const translations = TEMPLATE_NAME_TRANSLATIONS[locale];
  if (!translations) return name;
  const { prefix, words, suffix } = splitTemplateName(name);
  const translated = translations[words];
  return translated === undefined ? name : prefix + translated + suffix;
}

/**
 * A template's groups with their names and categories in `locale`: what
 * the template picker previews and what a budget created in that Locale
 * is seeded with.
 */
export function localizeTemplateGroups(
  groups: readonly CategoryGroupSeed[],
  locale: Locale,
): readonly CategoryGroupSeed[] {
  if (!TEMPLATE_NAME_TRANSLATIONS[locale]) return groups;
  return groups.map((group) => ({
    name: translateTemplateName(group.name, locale),
    categories: group.categories.map((category) => translateTemplateName(category, locale)),
  }));
}
