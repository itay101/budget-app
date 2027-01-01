import { prisma } from "@/lib/prisma";
import { loadTransactionsView } from "@/lib/transactionsView";
import { STARTING_BALANCE_PAYEE } from "@/lib/payees";
import type { TransactionFilters } from "@/lib/transactionFilters";

jest.mock("@/lib/prisma", () => ({
  prisma: {
    transaction: { findMany: jest.fn(), count: jest.fn() },
  },
}));

const mockFindMany = jest.mocked(prisma.transaction.findMany);
const mockCount = jest.mocked(prisma.transaction.count);

const noFilters: TransactionFilters = {
  dateFrom: "",
  dateTo: "",
  preset: null,
  category: "",
  direction: "all",
  q: "",
};

describe("loadTransactionsView", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockFindMany.mockResolvedValue([]);
    mockCount.mockResolvedValue(0);
  });

  // The starting-balance divergence #97 exists to fix: a single account's
  // own starting-balance transaction is a real row of that account's
  // history, so it stays in the accountId branch's `where` - only the
  // budget-wide accountId-less branch excludes it (see the account-less
  // test below).
  it("does not exclude the starting-balance payee when scoped to a single account", async () => {
    await loadTransactionsView({
      budgetId: "budget-1",
      accountId: "account-1",
      filters: noFilters,
    });

    // #244: only top-level rows, so a split counts once (ADR 0016).
    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { accountId: "account-1", parentTransactionId: null } }),
    );
    expect(mockCount).toHaveBeenCalledWith({
      where: { accountId: "account-1", parentTransactionId: null },
    });
  });

  it("scopes to the account and includes payee/category plus the transfer twin", async () => {
    await loadTransactionsView({
      budgetId: "budget-1",
      accountId: "account-1",
      filters: noFilters,
    });

    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        include: expect.objectContaining({
          payee: true,
          category: true,
          transferTransaction: {
            select: { parentTransactionId: true, account: { select: { name: true } } },
          },
        }),
      }),
    );
  });

  it("excludes the starting-balance payee budget-wide when no accountId is given", async () => {
    await loadTransactionsView({
      budgetId: "budget-1",
      filters: noFilters,
    });

    const expectedWhere = {
      account: { budgetId: "budget-1" },
      NOT: { payee: { name: STARTING_BALANCE_PAYEE } },
      parentTransactionId: null,
    };
    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expectedWhere }),
    );
    expect(mockCount).toHaveBeenCalledWith({ where: expectedWhere });
  });

  it("includes the account name when no accountId is given", async () => {
    await loadTransactionsView({
      budgetId: "budget-1",
      filters: noFilters,
    });

    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        include: expect.objectContaining({
          payee: true,
          category: true,
          account: { select: { name: true, onBudget: true } },
          transferTransaction: {
            select: { parentTransactionId: true, account: { select: { name: true } } },
          },
        }),
      }),
    );
  });

  it("merges the filters' where clause into the findMany call but not into count", async () => {
    await loadTransactionsView({
      budgetId: "budget-1",
      accountId: "account-1",
      filters: { ...noFilters, direction: "inflow" },
    });

    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { accountId: "account-1", amount: { gt: 0 }, parentTransactionId: null },
      }),
    );
    expect(mockCount).toHaveBeenCalledWith({
      where: { accountId: "account-1", parentTransactionId: null },
    });
  });

  it("maps transfer rows to a Transfer: payee label and returns totalCount", async () => {
    mockFindMany.mockResolvedValue([
      {
        id: "t1",
        date: new Date("2026-11-15T00:00:00.000Z"),
        payee: null,
        categoryId: null,
        memo: null,
        amount: -5_000,
        cleared: "UNCLEARED",
        transferTransactionId: "t2",
        transferTransaction: { account: { name: "Savings" } },
        account: { name: "Checking" },
      },
    ] as never);
    mockCount.mockResolvedValue(42);

    const result = await loadTransactionsView({
      budgetId: "budget-1",
      filters: noFilters,
    });

    expect(result.totalCount).toBe(42);
    expect(result.transactions[0]).toEqual(
      expect.objectContaining({
        id: "t1",
        payee: { name: "Transfer: Savings" },
        transferTransactionId: "t2",
        transferOtherAccountName: "Savings",
      }),
    );
  });

  it("passes each row's flag through to the table (#245)", async () => {
    mockFindMany.mockResolvedValue([
      {
        id: "t1",
        date: new Date("2026-11-15T00:00:00.000Z"),
        payee: { name: "Costco" },
        categoryId: null,
        memo: null,
        amount: -5_000,
        cleared: "UNCLEARED",
        transferTransactionId: null,
        transferTransaction: null,
        flag: "RED",
      },
      {
        id: "t2",
        date: new Date("2026-11-14T00:00:00.000Z"),
        payee: { name: "Netflix" },
        categoryId: null,
        memo: null,
        amount: -1_000,
        cleared: "UNCLEARED",
        transferTransactionId: null,
        transferTransaction: null,
        flag: null,
      },
    ] as never);
    mockCount.mockResolvedValue(2);

    const result = await loadTransactionsView({
      budgetId: "budget-1",
      accountId: "account-1",
      filters: noFilters,
    });

    expect(result.transactions.map((t) => t.flag)).toEqual(["RED", null]);
  });

  describe("split transactions (#244 / ADR 0016)", () => {
    it("lists matching lines instead of top-level rows under a category filter", async () => {
      await loadTransactionsView({
        budgetId: "budget-1",
        accountId: "account-1",
        filters: { ...noFilters, category: "groceries" },
      });

      expect(mockFindMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { accountId: "account-1", categoryId: "groceries" } }),
      );
    });

    it("never lists a split parent as Uncategorized, but does list uncategorized lines", async () => {
      await loadTransactionsView({
        budgetId: "budget-1",
        accountId: "account-1",
        filters: { ...noFilters, category: "__uncategorized__" },
      });

      expect(mockFindMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            accountId: "account-1",
            categoryId: null,
            AND: [{ account: { onBudget: true } }],
            splitLines: { none: {} },
          },
        }),
      );
    });

    it("hands a split its lines, with each Transfer line's account", async () => {
      mockFindMany.mockResolvedValue([
        {
          id: "split-1",
          date: new Date("2026-12-05T00:00:00.000Z"),
          payee: { name: "Costco" },
          categoryId: null,
          memo: null,
          amount: -100_000,
          cleared: "UNCLEARED",
          transferTransactionId: null,
          transferTransaction: null,
          flag: null,
          parentTransactionId: null,
          parentTransaction: null,
          splitLines: [
            { id: "l1", categoryId: "groceries", memo: "Food", amount: -75_000, transferTransaction: null },
            {
              id: "l2",
              categoryId: null,
              memo: null,
              amount: -25_000,
              transferTransaction: { account: { id: "savings", name: "Savings" } },
            },
          ],
        },
      ] as never);

      const { transactions } = await loadTransactionsView({
        budgetId: "budget-1",
        accountId: "account-1",
        filters: noFilters,
      });

      expect(transactions[0].splitLines).toEqual([
        { id: "l1", categoryId: "groceries", memo: "Food", amount: -75_000, transferAccountId: null, transferAccountName: null },
        { id: "l2", categoryId: null, memo: null, amount: -25_000, transferAccountId: "savings", transferAccountName: "Savings" },
      ]);
    });

    it("labels a listed line with its split's payee and flag, and marks a counterpart", async () => {
      mockFindMany.mockResolvedValue([
        {
          id: "l1",
          date: new Date("2026-12-05T00:00:00.000Z"),
          payee: null,
          categoryId: "groceries",
          memo: "Food",
          amount: -75_000,
          cleared: "UNCLEARED",
          transferTransactionId: null,
          transferTransaction: null,
          flag: null,
          parentTransactionId: "split-1",
          parentTransaction: { payee: { name: "Costco" }, flag: "RED" },
          splitLines: [],
        },
        {
          id: "twin",
          date: new Date("2026-12-05T00:00:00.000Z"),
          payee: null,
          categoryId: null,
          memo: null,
          amount: 25_000,
          cleared: "UNCLEARED",
          transferTransactionId: "l2",
          transferTransaction: { parentTransactionId: "split-1", account: { name: "Checking" } },
          flag: null,
          parentTransactionId: null,
          parentTransaction: null,
          splitLines: [],
        },
      ] as never);

      const { transactions } = await loadTransactionsView({ budgetId: "budget-1", filters: noFilters });

      expect(transactions[0]).toMatchObject({ payee: { name: "Costco" }, flag: "RED", splitParentId: "split-1" });
      expect(transactions[1]).toMatchObject({
        payee: { name: "Transfer: Checking" },
        splitCounterpartAccountName: "Checking",
      });
      expect(transactions[1].splitLines).toBeUndefined();
    });
  });
});
