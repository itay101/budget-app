import { getCategoryDeleteInfo } from "@/lib/budget";
import { prisma } from "@/lib/prisma";

jest.mock("next/headers", () => ({ cookies: jest.fn() }));
jest.mock("@/lib/auth", () => ({ getCurrentUser: jest.fn() }));
jest.mock("@/lib/prisma", () => ({
  prisma: {
    category: { findMany: jest.fn() },
    transaction: { groupBy: jest.fn() },
    categoryMonth: { findMany: jest.fn() },
  },
}));

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(prisma.category.findMany).mockResolvedValue([{ id: "rent" }, { id: "old" }, { id: "empty" }] as never);
  jest.mocked(prisma.transaction.groupBy).mockResolvedValue([{ categoryId: "rent", _count: { _all: 4 } }] as never);
  jest.mocked(prisma.categoryMonth.findMany).mockResolvedValue([
    { categoryId: "old", budgeted: 50_000 },
    { categoryId: "old", budgeted: 70_000 },
    { categoryId: "rent", budgeted: 10_000 },
  ] as never);
});

describe("getCategoryDeleteInfo (ADR 0012)", () => {
  it("gives each deletable category its transaction count and what returns to Ready to Assign", async () => {
    expect(await getCategoryDeleteInfo("budget-1")).toEqual({
      rent: { transactionCount: 4, assignedTotal: 10_000, monthCount: 1 },
      old: { transactionCount: 0, assignedTotal: 120_000, monthCount: 2 },
      empty: { transactionCount: 0, assignedTotal: 0, monthCount: 0 },
    });
  });

  it("reads only regular categories in this budget, every month included", async () => {
    await getCategoryDeleteInfo("budget-1");
    const inBudget = { categoryGroup: { budgetId: "budget-1", systemKind: null }, paymentForAccountId: null };
    expect(prisma.category.findMany).toHaveBeenCalledWith({ where: inBudget, select: { id: true } });
    expect(jest.mocked(prisma.categoryMonth.findMany).mock.calls[0][0]).toEqual({
      where: { category: inBudget, budgeted: { not: 0 } },
      select: { categoryId: true, budgeted: true },
    });
  });
});
