import type { User } from "@prisma/client";
import {
  approveTransactionsAs,
  createTransactionAs,
  deleteTransactionAs,
  setTransactionsClearedAs,
  setTransactionsFlagAs,
  updateTransactionAs,
} from "@/app/(app)/accounts/transactionWrites";
import { saveSplitTransactionAs } from "@/app/(app)/accounts/splitWrites";
import { setAssignedAs } from "@/app/(app)/budget/assignWrites";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import {
  accessibleBudgetWhere,
  requireAccountAccess,
  requireBudgetAccess,
  requireCategoryAccess,
} from "@/lib/authorization";
import { requireNavigableMonth } from "@/lib/budget";

// The shared write functions (#286) run every check for the User they're
// given, never for whoever the session says is signed in: the REST API
// calls them with a bearer token's User and no session at all.

jest.mock("@/lib/auth", () => ({ getCurrentUser: jest.fn() }));
jest.mock("@/lib/budget", () => ({ requireNavigableMonth: jest.fn() }));
jest.mock("@/lib/authorization", () => ({
  accessibleBudgetWhere: jest.fn((userId: string) => ({ OR: [{ ownerId: userId }] })),
  requireAccountAccess: jest.fn(),
  requireBudgetAccess: jest.fn(),
  requireCategoryAccess: jest.fn(),
}));
jest.mock("@/lib/systemCategories", () => ({
  assertCategoryUsable: jest.fn(),
  assertNotSystem: jest.requireActual("@/lib/systemCategories").assertNotSystem,
}));
jest.mock("./ledger", () => ({
  applyBalanceDelta: jest.fn(),
  findOrCreatePayee: jest.fn(() => Promise.resolve("payee-1")),
}));
jest.mock("@/lib/prisma", () => ({
  prisma: {
    account: { findUniqueOrThrow: jest.fn() },
    transaction: {
      create: jest.fn(),
      delete: jest.fn(),
      findMany: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      updateMany: jest.fn(),
    },
    categoryMonth: { findUnique: jest.fn(), upsert: jest.fn() },
    auditEntry: { create: jest.fn(), createMany: jest.fn() },
    $transaction: jest.fn(),
  },
}));

const apiUser = { id: "api-user" } as User;

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(prisma.$transaction).mockImplementation(((fn: (tx: unknown) => unknown) => fn(prisma)) as never);
  jest.mocked(requireAccountAccess).mockResolvedValue({ user: apiUser, budgetId: "budget-1" });
  jest.mocked(requireBudgetAccess).mockResolvedValue({ user: apiUser, budget: { id: "budget-1" } } as never);
  jest.mocked(prisma.account.findUniqueOrThrow).mockResolvedValue({ onBudget: true } as never);
});

afterEach(() => {
  expect(getCurrentUser).not.toHaveBeenCalled();
});

const stored = {
  accountId: "checking",
  amount: -50_000,
  date: new Date("2026-12-01T00:00:00Z"),
  payeeId: "payee-1",
  categoryId: "groceries",
  memo: null,
  transferTransactionId: null,
  parentTransactionId: null,
  transferTransaction: null,
  account: { budgetId: "budget-1", onBudget: true },
  _count: { splitLines: 0 },
};

describe("createTransactionAs", () => {
  it("checks the account for the given User and returns the new row", async () => {
    jest.mocked(prisma.transaction.create).mockResolvedValue({ id: "t-new" } as never);

    const result = await createTransactionAs(apiUser, {
      accountId: "checking",
      date: new Date("2026-12-05T00:00:00Z"),
      payeeName: "Costco",
      categoryId: "groceries",
      memo: null,
      amount: -42_500,
      linkTransactionId: null,
    });

    expect(requireAccountAccess).toHaveBeenCalledWith("checking", apiUser);
    expect(result).toEqual({ transactionId: "t-new", accountIds: ["checking"] });
    expect(prisma.transaction.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ accountId: "checking", payeeId: "payee-1", amount: -42_500 }),
    });
  });
});

describe("updateTransactionAs", () => {
  it("returns null and writes nothing when the edit names no field", async () => {
    jest.mocked(prisma.transaction.findUniqueOrThrow).mockResolvedValue(stored as never);

    await expect(updateTransactionAs(apiUser, { transactionId: "t-1" })).resolves.toBeNull();

    expect(requireBudgetAccess).toHaveBeenCalledWith("budget-1", apiUser);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe("deleteTransactionAs", () => {
  it("checks the budget for the given User and backs the amount out", async () => {
    jest.mocked(prisma.transaction.findUniqueOrThrow).mockResolvedValue(stored as never);
    jest.mocked(prisma.transaction.delete).mockResolvedValue({ id: "t-1" } as never);

    await expect(deleteTransactionAs(apiUser, "t-1")).resolves.toEqual(["checking"]);

    expect(requireBudgetAccess).toHaveBeenCalledWith("budget-1", apiUser);
    expect(prisma.transaction.delete).toHaveBeenCalledWith({ where: { id: "t-1" } });
  });
});

describe("approveTransactionsAs and setTransactionsFlagAs", () => {
  it("scope the rows to the given User's budgets", async () => {
    jest.mocked(prisma.transaction.findMany).mockResolvedValue([
      { id: "t-1", accountId: "checking", flag: null, account: { budgetId: "budget-1" } },
    ] as never);

    await expect(approveTransactionsAs(apiUser, ["t-1"])).resolves.toEqual(["checking"]);
    await expect(setTransactionsFlagAs(apiUser, ["t-1"], "RED")).resolves.toEqual(["checking"]);

    expect(jest.mocked(accessibleBudgetWhere).mock.calls).toEqual([["api-user"], ["api-user"]]);
  });

  it("do nothing for an empty list", async () => {
    await expect(approveTransactionsAs(apiUser, [])).resolves.toEqual([]);
    await expect(setTransactionsFlagAs(apiUser, [], null)).resolves.toEqual([]);
    expect(prisma.transaction.findMany).not.toHaveBeenCalled();
  });
});

describe("setTransactionsClearedAs", () => {
  it("changes only reachable top-level rows that aren't reconciled, and audits each", async () => {
    jest.mocked(prisma.transaction.findMany).mockResolvedValue([
      { id: "t-1", accountId: "checking", cleared: "UNCLEARED", account: { budgetId: "budget-1" } },
    ] as never);

    await expect(setTransactionsClearedAs(apiUser, ["t-1", "t-2"], "CLEARED")).resolves.toEqual(["checking"]);

    expect(prisma.transaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: { in: ["t-1", "t-2"] },
          parentTransactionId: null,
          cleared: { notIn: ["RECONCILED", "CLEARED"] },
        }),
      }),
    );
    expect(accessibleBudgetWhere).toHaveBeenCalledWith("api-user");
    expect(prisma.transaction.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["t-1"] } },
      data: { cleared: "CLEARED" },
    });
    expect(prisma.auditEntry.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          entityId: "t-1",
          actorId: "api-user",
          changes: { cleared: ["UNCLEARED", "CLEARED"] },
        }),
      ],
    });
  });

  it("writes nothing when no row would change", async () => {
    jest.mocked(prisma.transaction.findMany).mockResolvedValue([] as never);
    await expect(setTransactionsClearedAs(apiUser, ["t-1"], "UNCLEARED")).resolves.toEqual([]);
    await expect(setTransactionsClearedAs(apiUser, [], "UNCLEARED")).resolves.toEqual([]);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe("saveSplitTransactionAs", () => {
  it("refuses lines that don't add up before checking access", async () => {
    await expect(
      saveSplitTransactionAs(
        apiUser,
        { accountId: "checking" },
        {
          date: new Date("2026-12-05T00:00:00Z"),
          payeeName: "Costco",
          memo: null,
          amount: -100_000,
          lines: [
            { categoryId: "groceries", transferAccountId: null, memo: null, amount: -60_000 },
            { categoryId: "household", transferAccountId: null, memo: null, amount: -30_000 },
          ],
        },
      ),
    ).rejects.toThrow(/add up/);
    expect(requireAccountAccess).not.toHaveBeenCalled();
  });
});

describe("setAssignedAs", () => {
  beforeEach(() => {
    jest.mocked(requireCategoryAccess).mockResolvedValue({
      user: apiUser,
      budgetId: "budget-1",
      systemKind: null,
      paymentForAccountId: null,
    });
    jest.mocked(requireNavigableMonth).mockResolvedValue(new Date(Date.UTC(2026, 11, 1)));
  });

  it("checks the category for the given User and skips an unchanged amount", async () => {
    jest.mocked(prisma.categoryMonth.findUnique).mockResolvedValue({ budgeted: 200_000 } as never);

    await expect(
      setAssignedAs(apiUser, { categoryId: "rent", month: "2026-12", budgeted: 200_000 }),
    ).resolves.toBe(false);

    expect(requireCategoryAccess).toHaveBeenCalledWith("rent", apiUser);
    expect(prisma.categoryMonth.upsert).not.toHaveBeenCalled();
  });

  it("writes and audits a new amount", async () => {
    jest.mocked(prisma.categoryMonth.findUnique).mockResolvedValue(null);
    jest.mocked(prisma.categoryMonth.upsert).mockResolvedValue({ id: "cm-1" } as never);

    await expect(
      setAssignedAs(apiUser, { categoryId: "rent", month: "2026-12", budgeted: 150_000 }),
    ).resolves.toBe(true);

    expect(prisma.categoryMonth.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ create: expect.objectContaining({ budgeted: 150_000 }) }),
    );
    expect(prisma.auditEntry.create).toHaveBeenCalled();
  });
});
