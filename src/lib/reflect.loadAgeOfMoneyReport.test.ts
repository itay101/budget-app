import { loadAgeOfMoneyReport } from "@/lib/reflect";
import { parseReflectFilters } from "@/lib/reflectFilters";
import { prisma } from "@/lib/prisma";

jest.mock("@/lib/prisma", () => ({
  prisma: { transaction: { findMany: jest.fn() } },
}));

const current = new Date(Date.UTC(2026, 11, 1));

beforeEach(() => jest.clearAllMocks());

describe("loadAgeOfMoneyReport (#246)", () => {
  it("reads every cash flow up to the range's end, leaving out cash-to-cash Transfers and Starting Balances", async () => {
    (prisma.transaction.findMany as jest.Mock).mockResolvedValue([]);

    await loadAgeOfMoneyReport(
      "b1",
      // The account and category filters don't apply to Age of Money.
      parseReflectFilters({ range: "3m", account: ["a1"], category: ["c1"] }, current),
    );

    const query = (prisma.transaction.findMany as jest.Mock).mock.calls[0][0];
    expect(query.where).toEqual({
      account: { budgetId: "b1", onBudget: true, type: { notIn: ["CREDIT_CARD", "LINE_OF_CREDIT"] } },
      parentTransactionId: null,
      date: { lt: new Date(Date.UTC(2027, 0, 1)) },
      AND: [
        { OR: [{ payeeId: null }, { payee: { name: { not: "Starting Balance" } } }] },
        {
          OR: [
            { transferTransactionId: null },
            {
              transferTransaction: {
                account: { OR: [{ onBudget: false }, { type: { in: ["CREDIT_CARD", "LINE_OF_CREDIT"] } }] },
              },
            },
          ],
        },
      ],
    });
    expect(query.orderBy).toEqual([{ date: "asc" }, { createdAt: "asc" }]);
  });

  it("builds the report for the range's months from those flows", async () => {
    (prisma.transaction.findMany as jest.Mock).mockResolvedValue([
      { date: new Date(Date.UTC(2026, 9, 1)), amount: 100_000 },
      { date: new Date(Date.UTC(2026, 9, 11)), amount: -10_000 },
    ]);

    const report = await loadAgeOfMoneyReport("b1", parseReflectFilters({ range: "3m" }, current));

    expect(report.months).toEqual(["2026-10", "2026-11", "2026-12"]);
    expect(report.outflows).toEqual([1, 0, 0]);
    expect(report.ages).toEqual([null, null, null]);
    expect(report.totalOutflows).toBe(1);
  });
});
