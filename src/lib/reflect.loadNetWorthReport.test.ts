import { loadNetWorthReport } from "@/lib/reflect";
import { parseReflectFilters } from "@/lib/reflectFilters";
import { prisma } from "@/lib/prisma";

jest.mock("@/lib/prisma", () => ({
  prisma: {
    account: { findMany: jest.fn() },
    transaction: { findMany: jest.fn(), groupBy: jest.fn() },
  },
}));

const current = new Date(Date.UTC(2026, 11, 1));

beforeEach(() => jest.clearAllMocks());

describe("loadNetWorthReport (#246)", () => {
  it("reads every account, tracking ones too, and only parent transactions (ADR 0016)", async () => {
    (prisma.account.findMany as jest.Mock).mockResolvedValue([]);
    (prisma.transaction.groupBy as jest.Mock).mockResolvedValue([]);
    (prisma.transaction.findMany as jest.Mock).mockResolvedValue([]);

    await loadNetWorthReport("b1", parseReflectFilters({ range: "3m" }, current));

    const accountWhere = { budgetId: "b1" };
    expect((prisma.account.findMany as jest.Mock).mock.calls[0][0].where).toEqual(accountWhere);
    expect((prisma.transaction.groupBy as jest.Mock).mock.calls[0][0].where).toEqual({
      account: accountWhere,
      parentTransactionId: null,
      date: { lt: new Date(Date.UTC(2026, 9, 1)) },
    });
    expect((prisma.transaction.findMany as jest.Mock).mock.calls[0][0].where).toEqual({
      account: accountWhere,
      parentTransactionId: null,
      date: { gte: new Date(Date.UTC(2026, 9, 1)), lt: new Date(Date.UTC(2027, 0, 1)) },
    });
  });

  it("follows the account filter and starts each account from its balance before the range", async () => {
    (prisma.account.findMany as jest.Mock).mockResolvedValue([
      { id: "a1", name: "Checking", onBudget: true, closed: false },
    ]);
    (prisma.transaction.groupBy as jest.Mock).mockResolvedValue([{ accountId: "a1", _sum: { amount: 1_000_000 } }]);
    (prisma.transaction.findMany as jest.Mock).mockResolvedValue([
      { accountId: "a1", date: new Date(Date.UTC(2026, 11, 2)), amount: 250_000 },
    ]);

    const report = await loadNetWorthReport("b1", parseReflectFilters({ range: "this-month", account: ["a1"] }, current));

    expect((prisma.account.findMany as jest.Mock).mock.calls[0][0].where).toEqual({
      budgetId: "b1",
      id: { in: ["a1"] },
    });
    expect(report.netWorth).toEqual([1_250_000]);
    expect(report.change).toBe(250_000);
  });
});
