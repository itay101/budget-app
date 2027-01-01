import { seedCategoryGroups } from "@/lib/defaultCategories";
import { localizeTemplateGroups } from "@/lib/budgetTemplateTranslations";
import { getBudgetTemplate } from "@/lib/budgetTemplates";
import { fillBlankBudget } from "./fillBlankBudget";

jest.mock("@/lib/defaultCategories", () => ({ seedCategoryGroups: jest.fn() }));

const count = jest.fn();
const tx = { categoryGroup: { count } } as never;

beforeEach(() => {
  jest.clearAllMocks();
  count.mockResolvedValue(0);
});

describe("fillBlankBudget", () => {
  it("seeds the picked template's groups, in the gallery's language, into a budget with no categories", async () => {
    await fillBlankBudget(tx, { budgetId: "b-1", actorId: "u-1", templateId: "minimalist", locale: "he" });
    expect(count).toHaveBeenCalledWith({ where: { budgetId: "b-1", systemKind: null } });
    expect(seedCategoryGroups).toHaveBeenCalledWith(tx, {
      budgetId: "b-1",
      actorId: "u-1",
      groups: localizeTemplateGroups(getBudgetTemplate("minimalist")!.groups, "he"),
    });
  });

  it("refuses a budget that already has categories of its own", async () => {
    count.mockResolvedValue(1);
    await expect(
      fillBlankBudget(tx, { budgetId: "b-1", actorId: "u-1", templateId: "minimalist", locale: "en" }),
    ).rejects.toMatchObject({ key: "budgetNotBlank" });
    expect(seedCategoryGroups).not.toHaveBeenCalled();
  });

  it("refuses an unknown template and the blank one", async () => {
    for (const templateId of ["nope", "blank"]) {
      await expect(fillBlankBudget(tx, { budgetId: "b-1", actorId: "u-1", templateId, locale: "en" })).rejects.toMatchObject({
        key: "templateRequired",
      });
    }
    expect(seedCategoryGroups).not.toHaveBeenCalled();
  });
});
