import { incomeWhere, loadIncomeExpenseReport } from "@/lib/reflect";
import { parseReflectFilters } from "@/lib/reflectFilters";
import { prisma } from "@/lib/prisma";

jest.mock("@/lib/prisma", () => ({
  prisma: {
    transaction: { findMany: jest.fn() },
    category: { findMany: jest.fn() },
  },
}));

const current = new Date(Date.UTC(2026, 11, 1));
const notStartingBalance = { OR: [{ payeeId: null }, { payee: { name: { not: "Starting Balance" } } }] };

beforeEach(() => jest.clearAllMocks());

describe("incomeWhere (#246)", () => {
  it("reads Ready to Assign money and uncategorized money in, leaving Starting Balances out", () => {
    expect(incomeWhere("b1", parseReflectFilters({ range: "3m" }, current))).toEqual({
      account: { budgetId: "b1", onBudget: true },
      date: { gte: new Date(Date.UTC(2026, 9, 1)), lt: new Date(Date.UTC(2027, 0, 1)) },
      AND: [
        {
          OR: [
            { category: { systemKind: "READY_TO_ASSIGN" } },
            { categoryId: null, amount: { gt: 0 }, transferTransactionId: null, splitLines: { none: {} } },
          ],
        },
        notStartingBalance,
      ],
    });
  });

  it("follows the account filter but not the category filter", () => {
    const where = incomeWhere("b1", parseReflectFilters({ account: ["a1"], category: ["c1"] }, current));
    expect(where.account).toEqual({ budgetId: "b1", onBudget: true, id: { in: ["a1"] } });
    expect(JSON.stringify(where)).not.toContain("c1");
  });
});

describe("loadIncomeExpenseReport (#246)", () => {
  it("names income by its payee, the parent's payee for a split line, or the account a transfer came from", async () => {
    const findMany = prisma.transaction.findMany as jest.Mock;
    findMany.mockImplementation(({ where }) =>
      Promise.resolve(
        "AND" in where
          ? [
              { date: new Date(Date.UTC(2026, 11, 2)), amount: 9_000_000, payee: { name: "Employer" }, parentTransaction: null },
              {
                date: new Date(Date.UTC(2026, 11, 3)),
                amount: 1_000_000,
                payee: null,
                parentTransaction: { payee: { name: "Employer" } },
              },
              {
                date: new Date(Date.UTC(2026, 11, 4)),
                amount: 2_000_000,
                payee: null,
                parentTransaction: null,
                transferTransaction: { account: { name: "Brokerage" } },
              },
              { date: new Date(Date.UTC(2026, 11, 5)), amount: 500, payee: null, parentTransaction: null },
            ]
          : [],
      ),
    );
    (prisma.category.findMany as jest.Mock).mockResolvedValue([]);

    const report = await loadIncomeExpenseReport("b1", parseReflectFilters({ range: "this-month" }, current));

    expect(report.income.lines.map((l) => [l.name, l.total])).toEqual([
      ["Employer", 10_000_000],
      ["Transfer from Brokerage", 2_000_000],
      ["No payee", 500],
    ]);
    expect(report.expenses.groups).toEqual([]);
    expect(report.net).toBe(12_000_500);
  });
});
