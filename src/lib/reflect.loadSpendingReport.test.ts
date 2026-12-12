import { getReflectOptions, loadSpendingReport, spendingWhere } from "@/lib/reflect";
import { parseReflectFilters } from "@/lib/reflectFilters";
import { prisma } from "@/lib/prisma";

jest.mock("@/lib/prisma", () => ({
  prisma: {
    transaction: { findMany: jest.fn() },
    category: { findMany: jest.fn() },
    account: { findMany: jest.fn() },
    categoryGroup: { findMany: jest.fn() },
  },
}));

const current = new Date(Date.UTC(2026, 11, 1));
const regular = { systemKind: null, paymentForAccountId: null };
const uncategorized = {
  categoryId: null,
  amount: { lt: 0 },
  transferTransactionId: null,
  splitLines: { none: {} },
  OR: [{ payeeId: null }, { payee: { name: { not: "Starting Balance" } } }],
};

beforeEach(() => jest.clearAllMocks());

describe("spendingWhere (#246)", () => {
  it("reads on-budget regular-category and Uncategorized spending in the month range", () => {
    expect(spendingWhere("b1", parseReflectFilters({ range: "3m" }, current))).toEqual({
      account: { budgetId: "b1", onBudget: true },
      date: { gte: new Date(Date.UTC(2026, 9, 1)), lt: new Date(Date.UTC(2027, 0, 1)) },
      OR: [{ category: regular }, uncategorized],
    });
  });

  it("narrows to the picked accounts", () => {
    const where = spendingWhere("b1", parseReflectFilters({ account: ["a1", "a2"] }, current));
    expect(where.account).toEqual({ budgetId: "b1", onBudget: true, id: { in: ["a1", "a2"] } });
  });

  it("narrows to the picked categories, leaving Uncategorized out unless picked", () => {
    expect(spendingWhere("b1", parseReflectFilters({ category: ["c1"] }, current)).OR).toEqual([
      { category: { ...regular, id: { in: ["c1"] } } },
    ]);
    expect(spendingWhere("b1", parseReflectFilters({ category: ["uncategorized"] }, current)).OR).toEqual([
      uncategorized,
    ]);
    expect(spendingWhere("b1", parseReflectFilters({ category: ["c1", "uncategorized"] }, current)).OR).toEqual([
      { category: { ...regular, id: { in: ["c1"] } } },
      uncategorized,
    ]);
  });

  it("counts only money out as Uncategorized, so unassigned income isn't negative spending", () => {
    const where = spendingWhere("b1", parseReflectFilters({}, current));
    const [, uncategorizedClause] = where.OR as Record<string, unknown>[];
    expect(uncategorizedClause.amount).toEqual({ lt: 0 });
  });

  it("leaves split parents out of Uncategorized but keeps every split line (ADR 0016)", () => {
    const where = spendingWhere("b1", parseReflectFilters({}, current));
    const [, uncategorizedClause] = where.OR as Record<string, unknown>[];
    expect(uncategorizedClause.splitLines).toEqual({ none: {} });
    expect(where).not.toHaveProperty("parentTransactionId");
    expect(uncategorizedClause).not.toHaveProperty("parentTransactionId");
  });
});

describe("loadSpendingReport", () => {
  it("builds the report from the selected rows and the budget's regular categories", async () => {
    jest.mocked(prisma.transaction.findMany).mockResolvedValue([
      { categoryId: "c1", date: new Date("2026-12-05T00:00:00Z"), amount: -42_000 },
    ] as never);
    jest.mocked(prisma.category.findMany).mockResolvedValue([
      { id: "c1", name: "Groceries", categoryGroup: { id: "g1", name: "Food" } },
    ] as never);

    const report = await loadSpendingReport("b1", parseReflectFilters({ range: "this-month" }, current));

    expect(report.total).toBe(42_000);
    expect(report.groups[0]).toMatchObject({ id: "g1", name: "Food", categories: [{ id: "c1", name: "Groceries" }] });
    expect(jest.mocked(prisma.category.findMany).mock.calls[0][0]).toMatchObject({
      where: { ...regular, categoryGroup: { budgetId: "b1" } },
    });
  });
});

describe("getReflectOptions", () => {
  it("offers on-budget accounts and only the groups that have regular categories", async () => {
    jest.mocked(prisma.account.findMany).mockResolvedValue([{ id: "a1", name: "Checking", closed: false }] as never);
    jest.mocked(prisma.categoryGroup.findMany).mockResolvedValue([
      { id: "g1", name: "Food", categories: [{ id: "c1", name: "Groceries" }] },
      { id: "g2", name: "Empty", categories: [] },
    ] as never);

    const options = await getReflectOptions("b1");

    expect(options.categoryGroups.map((g) => g.id)).toEqual(["g1"]);
    expect(jest.mocked(prisma.account.findMany).mock.calls[0][0]).toMatchObject({
      where: { budgetId: "b1", onBudget: true },
    });
    expect(jest.mocked(prisma.categoryGroup.findMany).mock.calls[0][0]).toMatchObject({
      where: { budgetId: "b1", systemKind: null },
    });
  });
});
