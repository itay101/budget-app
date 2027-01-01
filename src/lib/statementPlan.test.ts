import {
  categoryNameKey,
  closestTemplate,
  existingByName,
  reviewState,
  suggestPlan,
  templateCategoryGroup,
  type PlanLabels,
} from "./statementPlan";
import type { GroupSpend } from "./statementSpending";
import type { SpendingGroupId } from "./spendingGroups";

// Made-up figures only: no real statement goes in this public repo (#336).
const months6 = { "2026-06": 1, "2026-07": 1, "2026-08": 1, "2026-09": 1, "2026-10": 1, "2026-11": 1 };
const regular = (group: SpendingGroupId, monthly: number): GroupSpend => ({
  group,
  total: monthly * 6,
  byMonth: Object.fromEntries(Object.keys(months6).map((m) => [m, monthly])),
  largest: { date: "2026-06-05", amount: monthly },
});
const once = (group: SpendingGroupId, amount: number, date: string): GroupSpend => ({
  group,
  total: amount,
  byMonth: { [date.slice(0, 7)]: amount },
  largest: { date, amount },
});

const labels: PlanLabels = {
  spendingGroup: (group) => `group:${group}`,
  goal: (kind) => `goal:${kind}`,
  everydayGroup: "Everyday",
  goalsGroup: "Goals",
};
const today = new Date(Date.UTC(2026, 11, 27));

describe("templateCategoryGroup", () => {
  it("takes only general names, emoji and case ignored", () => {
    expect(templateCategoryGroup("🛒 Groceries")).toBe("groceries");
    expect(templateCategoryGroup("🔌 UTILITIES")).toBe("utilities");
    expect(templateCategoryGroup("🌎 Travel!")).toBe("travel");
    expect(templateCategoryGroup("💡 Electric")).toBeNull();
    expect(templateCategoryGroup("🩺 Pet Insurance")).toBeNull();
  });
});

describe("closestTemplate", () => {
  it("is the everyday template whose names cover the most spending", () => {
    expect(closestTemplate([regular("groceries", 400_000), regular("subscriptions", 50_000)]).id).toBe("adhd");
    expect(closestTemplate([regular("groceries", 400_000)]).id).toBe("beginner");
  });

  it("is Beginner when no template covers any", () => {
    expect(closestTemplate([regular("fees", 1_000)]).id).toBe("beginner");
    expect(closestTemplate([]).id).toBe("beginner");
  });
});

describe("suggestPlan", () => {
  it("names covered spending from the template in its group, the rest after the group, then the goals", () => {
    const plan = suggestPlan({
      spend: [regular("groceries", 400_000), regular("subscriptions", 50_000), once("fees", 30_000, "2026-08-10")],
      months: 6,
      goals: [{ kind: "emergencyFund", name: null, amount: 5_000_000, dueMonth: new Date(Date.UTC(2027, 11, 1)) }],
      locale: "en",
      today,
      labels,
    });
    expect(plan.templateId).toBe("adhd");
    expect(plan.groups.map((g) => [g.name, g.categories.map((c) => c.name)])).toEqual([
      ["Bills", ["📺 Subscriptions & Streaming"]],
      ["Frequent", ["🛒 Groceries"]],
      ["Everyday", ["group:fees"]],
      ["Goals", ["goal:emergencyFund"]],
    ]);
    const fees = plan.groups[2].categories[0];
    expect(fees.target).toMatchObject({ cadence: "YEARLY", amount: 30_000, dueDate: new Date(Date.UTC(2027, 7, 10)) });
    expect(plan.groups[3].categories[0].target).toMatchObject({ kind: "BALANCE", amount: 5_000_000 });
  });

  it("trims only the wants toward a monthly shortfall, at most 20% each", () => {
    const spend = [regular("housing", 4_000_000), regular("dining", 1_000_000), regular("shopping", 1_000_000)];
    const byKey = (shortfall: number) =>
      new Map(
        suggestPlan({ spend, months: 6, goals: [], locale: "en", today, labels, shortfall })
          .groups.flatMap((g) => g.categories)
          .map((c) => [c.key, c]),
      );

    // A ₪200 gap: each want drops 10%, rent stays.
    const small = byKey(200_000);
    expect(small.get("spending:dining")).toMatchObject({ target: { amount: 900_000 }, trimmedFrom: 1_000_000 });
    expect(small.get("spending:shopping")).toMatchObject({ target: { amount: 900_000 }, trimmedFrom: 1_000_000 });
    expect(small.get("spending:housing")!.target.amount).toBe(4_000_000);
    expect(small.get("spending:housing")!.trimmedFrom).toBeUndefined();

    // A ₪2,000 gap: capped at 20%; the debt goal covers the rest.
    expect(byKey(2_000_000).get("spending:dining")).toMatchObject({ target: { amount: 800_000 }, trimmedFrom: 1_000_000 });

    // No gap: nothing trimmed.
    expect(byKey(0).get("spending:dining")!.trimmedFrom).toBeUndefined();
  });

  it("uses the template's names in the user's language", () => {
    const plan = suggestPlan({ spend: [regular("groceries", 400_000)], months: 6, goals: [], locale: "he", today, labels });
    expect(plan.groups[0].categories[0].name).toBe("🛒 מכולת");
  });

  it("keeps an Other goal's own name, and only the first of two categories with one name", () => {
    const goal = { kind: "other" as const, name: "group:fees", amount: 1_000, dueMonth: new Date(Date.UTC(2027, 0, 1)) };
    const plan = suggestPlan({ spend: [regular("fees", 10_000)], months: 6, goals: [goal], locale: "en", today, labels });
    expect(plan.groups.flatMap((g) => g.categories.map((c) => c.key))).toEqual(["spending:fees"]);
  });
});

describe("reviewState", () => {
  const existing = existingByName([
    { name: "Groceries", hasTarget: true },
    { name: "  emergency   FUND ", hasTarget: false },
  ]);

  it("matches a Budget's category by name, emoji, spaces and case ignored", () => {
    expect(categoryNameKey("🛒  Groceries ")).toBe("groceries");
    expect(reviewState("🛒 Groceries", existing)).toBe("hasTarget");
    expect(reviewState("Emergency fund", existing)).toBe("addTarget");
    expect(reviewState("Travel", existing)).toBe("new");
  });
});
