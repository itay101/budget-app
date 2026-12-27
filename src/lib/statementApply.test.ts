import { parseApplyPlan, planToJson, MAX_APPLY_CATEGORIES } from "./statementApply";
import type { Target } from "./targets";

const monthly: Target = { kind: "SET_ASIDE", cadence: "MONTHLY", amount: 435_000, weekday: null, dueDay: null, dueDate: null };
const yearly: Target = { ...monthly, cadence: "YEARLY", amount: 600_000, dueDate: new Date(Date.UTC(2027, 6, 14)) };
const balance: Target = { ...monthly, kind: "BALANCE", cadence: null, amount: 5_000_000, dueDate: new Date(Date.UTC(2027, 11, 1)) };

const plan = {
  groups: [
    { name: "Frequent", categories: [{ name: "🛒 Groceries", target: monthly, replaceTarget: false }] },
    {
      name: "Goals",
      categories: [
        { name: "Insurance", target: yearly, replaceTarget: true },
        { name: "Emergency fund", target: balance, replaceTarget: false },
      ],
    },
  ],
};

describe("parseApplyPlan", () => {
  it("reads back what planToJson writes", () => {
    expect(parseApplyPlan(planToJson(plan))).toEqual(plan);
  });

  it("refuses broken JSON, a missing name, an incomplete target and an empty plan", () => {
    const broken = (groups: unknown) => () => parseApplyPlan(JSON.stringify({ groups }));
    expect(() => parseApplyPlan("{")).toThrow();
    expect(broken([])).toThrow();
    expect(broken([{ name: " ", categories: [{ name: "A", target: { kind: "SET_ASIDE", cadence: "MONTHLY", amount: 1000 } }] }])).toThrow();
    expect(broken([{ name: "G", categories: [{ name: "A", target: { kind: "SET_ASIDE", cadence: "YEARLY", amount: 1000 } }] }])).toThrow();
    expect(broken([{ name: "G", categories: [{ name: "A", target: { kind: "SET_ASIDE", cadence: "MONTHLY", amount: 1.5 } }] }])).toThrow();
    expect(broken([{ name: "G", categories: [{ name: "A", target: { kind: "SET_ASIDE", cadence: "WEEKLY", amount: 1000 } }] }])).toThrow();
  });

  it("takes at most MAX_APPLY_CATEGORIES categories", () => {
    const category = { name: "A", target: monthly, replaceTarget: false };
    const many = { groups: [{ name: "G", categories: Array.from({ length: MAX_APPLY_CATEGORIES + 1 }, () => category) }] };
    expect(() => parseApplyPlan(planToJson(many))).toThrow();
  });
});
