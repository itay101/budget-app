import { applyPlanRecords } from "./applyStatementPlan";
import type { Target } from "@/lib/targets";

/**
 * Applying the Statement Tool's plan (#344, docs/adr/0030) against a
 * stand-in transaction client: the audited* helpers run for real on it.
 */

const month = new Date(Date.UTC(2026, 11, 1));
const monthly: Target = { kind: "SET_ASIDE", cadence: "MONTHLY", amount: 435_000, weekday: null, dueDay: null, dueDate: null };
const existingTarget = { ...monthly, amount: 300_000, startMonth: new Date(Date.UTC(2026, 5, 1)) };

function fakeTx({ withTarget = false } = {}) {
  let id = 0;
  const created = (prefix: string) =>
    jest.fn(({ data }: { data: Record<string, unknown> }) => Promise.resolve({ id: `${prefix}-${++id}`, ...data }));
  return {
    categoryGroup: {
      findMany: jest.fn().mockResolvedValue([
        {
          id: "g-frequent",
          name: "Frequent",
          sortOrder: 0,
          categories: [
            { id: "c-groceries", name: "Groceries", sortOrder: 3, systemKind: null, paymentForAccountId: null },
            { id: "c-pay", name: "Visa", sortOrder: 4, systemKind: null, paymentForAccountId: "acc-1" },
          ],
        },
      ]),
      create: created("group"),
    },
    category: { create: created("cat") },
    categoryTarget: {
      findMany: jest.fn().mockResolvedValue(withTarget ? [existingTarget] : []),
      findUnique: jest.fn().mockResolvedValue(null),
      create: created("target"),
      update: jest.fn().mockResolvedValue({}),
    },
    auditEntry: { create: jest.fn().mockResolvedValue({}) },
  };
}

const plan = (replaceTarget = false) => ({
  groups: [
    { name: "🔁 Frequent", categories: [{ name: "🛒 Groceries", target: monthly, replaceTarget }] },
    { name: "Goals", categories: [{ name: "Emergency fund", target: { ...monthly, kind: "BALANCE" as const, cadence: null }, replaceTarget: false }] },
  ],
});

async function apply(tx: ReturnType<typeof fakeTx>, replaceTarget = false) {
  return applyPlanRecords(tx as never, { budgetId: "b-1", actorId: "u-1", month, plan: plan(replaceTarget) });
}

describe("applyPlanRecords", () => {
  it("adds a missing group and category after the others, and sets targets from this month", async () => {
    const tx = fakeTx();
    expect(await apply(tx)).toEqual({ categoriesAdded: 1, targetsSet: 2, targetsKept: 0 });
    expect(tx.categoryGroup.create).toHaveBeenCalledWith({ data: { budgetId: "b-1", name: "Goals", sortOrder: 1 } });
    expect(tx.category.create).toHaveBeenCalledTimes(1);
    expect(tx.category.create.mock.calls[0][0].data).toMatchObject({ name: "Emergency fund", sortOrder: 0 });
    // Groceries matched the Budget's own category by name: no duplicate, just its target.
    expect(tx.categoryTarget.create.mock.calls.map(([args]) => args.data.categoryId)).toEqual(["c-groceries", expect.stringMatching(/^cat-/)]);
    expect(tx.categoryTarget.create.mock.calls[0][0].data).toMatchObject({ startMonth: month, amount: 435_000 });
    expect(tx.auditEntry.create).toHaveBeenCalledTimes(4);
  });

  it("leaves a category's own target alone unless the user ticked to replace it", async () => {
    const kept = fakeTx({ withTarget: true });
    expect(await apply(kept)).toMatchObject({ targetsKept: 1, targetsSet: 1 });

    const replaced = fakeTx({ withTarget: true });
    replaced.categoryTarget.findUnique.mockImplementation((({ where }: { where: { categoryId_startMonth: { categoryId: string } } }) =>
      Promise.resolve(where.categoryId_startMonth.categoryId === "c-groceries" ? { id: "t-dec", ...existingTarget } : null)) as never);
    expect(await apply(replaced, true)).toMatchObject({ targetsKept: 0, targetsSet: 2 });
    expect(replaced.categoryTarget.update).toHaveBeenCalledWith({ where: { id: "t-dec" }, data: monthly });
  });
});
