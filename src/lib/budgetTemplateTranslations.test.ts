import { BUDGET_TEMPLATES, FALLBACK_TEMPLATE_ID, getBudgetTemplate } from "./budgetTemplates";
import {
  TEMPLATE_NAME_TRANSLATIONS,
  localizeTemplateGroups,
  splitTemplateName,
  translateTemplateName,
} from "./budgetTemplateTranslations";

const he = TEMPLATE_NAME_TRANSLATIONS.he!;
const TRANSLATED = BUDGET_TEMPLATES.filter((t) => t.id !== FALLBACK_TEMPLATE_ID);

function templateWords(): Set<string> {
  const words = new Set<string>();
  for (const template of TRANSLATED) {
    for (const group of template.groups) {
      for (const name of [group.name, ...group.categories]) words.add(splitTemplateName(name).words);
    }
  }
  return words;
}

describe("splitTemplateName", () => {
  it("separates leading and trailing emoji from the words", () => {
    expect(splitTemplateName("🛒 Groceries")).toEqual({ prefix: "🛒 ", words: "Groceries", suffix: "" });
    expect(splitTemplateName("Flowers 💐")).toEqual({ prefix: "", words: "Flowers", suffix: " 💐" });
    expect(splitTemplateName("👩🏻‍⚖️ Lawyer Fees").words).toBe("Lawyer Fees");
    expect(splitTemplateName("🛡️Prudent Reserves")).toEqual({
      prefix: "🛡️",
      words: "Prudent Reserves",
      suffix: "",
    });
    expect(splitTemplateName("Monthly")).toEqual({ prefix: "", words: "Monthly", suffix: "" });
  });
});

describe("template names in Hebrew", () => {
  it("has a Hebrew name for every template group and category, and none left over", () => {
    const words = templateWords();
    expect([...words].filter((w) => !(w in he))).toEqual([]);
    expect(Object.keys(he).filter((w) => !words.has(w))).toEqual([]);
    for (const translated of Object.values(he)) {
      expect(translated.trim()).toBe(translated);
      expect(translated).not.toBe("");
    }
  });

  it("keeps the emoji where the English name has it", () => {
    expect(translateTemplateName("🛒 Groceries", "he")).toBe("🛒 מכולת");
    expect(translateTemplateName("Flowers 💐", "he")).toBe("פרחים 💐");
  });

  it.each(TRANSLATED.map((t) => [t.id, t] as const))(
    "%s keeps its shape in Hebrew with no blank or duplicate names",
    (_id, template) => {
      const localized = localizeTemplateGroups(template.groups, "he");
      expect(localized.map((g) => g.categories.length)).toEqual(
        template.groups.map((g) => g.categories.length),
      );
      const groupNames = localized.map((g) => g.name);
      expect(new Set(groupNames).size).toBe(groupNames.length);
      for (const group of localized) {
        for (const name of [group.name, ...group.categories]) {
          expect(name.trim()).toBe(name);
          expect(name).not.toBe("");
        }
        expect(new Set(group.categories).size).toBe(group.categories.length);
      }
    },
  );

  it("leaves English and the already-Hebrew Household list as written", () => {
    const beginner = getBudgetTemplate("beginner")!;
    expect(localizeTemplateGroups(beginner.groups, "en")).toBe(beginner.groups);
    const household = getBudgetTemplate(FALLBACK_TEMPLATE_ID)!;
    expect(localizeTemplateGroups(household.groups, "he")).toEqual(household.groups);
  });
});
