import type { User } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireBudgetAccess } from "@/lib/authorization";
import { UserError } from "@/lib/userError";
import { getBudgetMonthRange } from "@/lib/budget";
import {
  findMonthCategory,
  loadPlanMonth,
  loadScopedTransactions,
  loadTransactions,
  resolvePlan,
} from "@/lib/api/planData";

jest.mock("@/lib/prisma", () => ({
  prisma: {
    budget: { findFirst: jest.fn() },
    transaction: { findMany: jest.fn() },
    account: { findFirst: jest.fn() },
    payee: { findFirst: jest.fn() },
    category: { findFirst: jest.fn() },
    budgetFlagName: { findMany: jest.fn() },
  },
}));

jest.mock("@/lib/authorization", () => ({
  ...jest.requireActual("@/lib/authorization"),
  requireBudgetAccess: jest.fn(),
}));

jest.mock("@/lib/budget", () => ({
  OLDEST_ACTIVE_FIRST: [{ archivedAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }],
  getBudgetMonthRange: jest.fn(),
  getBudgetMonthRows: jest.fn(),
}));

const mockFindFirst = jest.mocked(prisma.budget.findFirst);
const mockFindTransactions = jest.mocked(prisma.transaction.findMany);
const mockFlagNames = jest.mocked(prisma.budgetFlagName.findMany);
const mockRequireAccess = jest.mocked(requireBudgetAccess);
const mockFindAccount = jest.mocked(prisma.account.findFirst);
const mockFindCategory = jest.mocked(prisma.category.findFirst);
const mockMonthRange = jest.mocked(getBudgetMonthRange);

const user = { id: "user-1", defaultBudgetId: null } as User;
const budget = { id: "budget-1", name: "Home" };

beforeEach(() => {
  jest.clearAllMocks();
  mockFindTransactions.mockResolvedValue([]);
  mockFlagNames.mockResolvedValue([]);
});

describe("resolvePlan", () => {
  it("opens a plan the user can access", async () => {
    mockRequireAccess.mockResolvedValue({ budget } as never);
    await expect(resolvePlan(user, "budget-1")).resolves.toBe(budget);
    expect(mockRequireAccess).toHaveBeenCalledWith("budget-1", user);
  });

  it("answers 404 for a plan the user can't open", async () => {
    mockRequireAccess.mockRejectedValue(new UserError("budgetNotFound"));
    await expect(resolvePlan(user, "someone-elses")).rejects.toMatchObject({ status: 404, id: "404.2" });
  });

  it("reads last-used and default as the user's default budget", async () => {
    mockFindFirst.mockResolvedValue(budget as never);
    const withDefault = { ...user, defaultBudgetId: "budget-1" } as User;

    await expect(resolvePlan(withDefault, "last-used")).resolves.toBe(budget);
    expect(mockFindFirst).toHaveBeenCalledWith({
      where: expect.objectContaining({ id: "budget-1", deleted: false }),
    });
    expect(mockRequireAccess).not.toHaveBeenCalled();
  });

  it("falls back to the oldest budget without a default, Fresh Start archives last", async () => {
    mockFindFirst.mockResolvedValue(budget as never);
    await expect(resolvePlan(user, "default")).resolves.toBe(budget);
    expect(mockFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: [{ archivedAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }],
      }),
    );
  });

  it("answers 404 when the user has no budget at all", async () => {
    mockFindFirst.mockResolvedValue(null);
    await expect(resolvePlan(user, "last-used")).rejects.toMatchObject({ status: 404 });
  });
});

describe("loadTransactions", () => {
  /** The AND clauses of the one findMany call. */
  async function whereFor(...args: Parameters<typeof loadTransactions> extends [string, ...infer R] ? R : never) {
    await loadTransactions("budget-1", ...args);
    return (mockFindTransactions.mock.calls[0][0] as { where: { AND: unknown[] } }).where.AND;
  }

  it("lists only this budget's top-level transactions, oldest first", async () => {
    const and = await whereFor({});
    expect(and[0]).toEqual({ account: { budgetId: "budget-1" }, parentTransactionId: null });
    expect(mockFindTransactions.mock.calls[0][0]).toMatchObject({
      orderBy: [{ date: "asc" }, { createdAt: "asc" }],
    });
  });

  it("lists a split under any of its lines' categories", async () => {
    const and = await whereFor({ categoryId: "cat-1" });
    expect(and[1]).toEqual({
      OR: [{ categoryId: "cat-1" }, { splitLines: { some: { categoryId: "cat-1" } } }],
    });
  });

  it("scopes a month to its own dates", async () => {
    const and = await whereFor({ month: new Date("2026-12-01T00:00:00Z") });
    expect(and[1]).toEqual({
      date: { gte: new Date("2026-12-01T00:00:00Z"), lt: new Date("2027-01-01T00:00:00Z") },
    });
  });

  it("applies since_date and the unapproved type", async () => {
    const since = new Date("2026-12-10T00:00:00Z");
    const and = await whereFor({ accountId: "acc-1" }, { sinceDate: since, type: "unapproved" });
    expect(and.slice(1)).toEqual([{ accountId: "acc-1" }, { date: { gte: since } }, { approved: false }]);
  });

  it("counts uncategorized as the Uncategorized row does", async () => {
    const and = await whereFor({}, { sinceDate: null, type: "uncategorized" });
    expect(and[3]).toEqual({
      categoryId: null,
      splitLines: { none: {} },
      account: { onBudget: true },
      OR: [{ transferTransactionId: null }, { transferTransaction: { account: { onBudget: false } } }],
    });
  });
});

describe("loadScopedTransactions", () => {
  beforeEach(() => mockRequireAccess.mockResolvedValue({ budget } as never));

  it("answers 404 for an account outside the plan, before listing anything", async () => {
    mockFindAccount.mockResolvedValue(null);
    await expect(
      loadScopedTransactions(user, "budget-1", "account", "acc-x", new URLSearchParams()),
    ).rejects.toMatchObject({ status: 404 });
    expect(mockFindAccount).toHaveBeenCalledWith({ where: { id: "acc-x", budgetId: "budget-1" }, select: { id: true } });
    expect(mockFindTransactions).not.toHaveBeenCalled();
  });

  it("checks a category through its group's budget, then lists it", async () => {
    mockFindCategory.mockResolvedValue({ id: "cat-1" } as never);
    await expect(
      loadScopedTransactions(user, "budget-1", "category", "cat-1", new URLSearchParams("type=unapproved")),
    ).resolves.toEqual([]);
    expect(mockFindCategory).toHaveBeenCalledWith({
      where: { id: "cat-1", categoryGroup: { budgetId: "budget-1" } },
      select: { id: true },
    });
    const and = (mockFindTransactions.mock.calls[0][0] as { where: { AND: unknown[] } }).where.AND;
    expect(and[3]).toEqual({ approved: false });
  });
});

describe("loadPlanMonth", () => {
  beforeEach(() => mockRequireAccess.mockResolvedValue({ budget } as never));

  it("answers 400 for a month it can't read", async () => {
    await expect(loadPlanMonth(user, "budget-1", "soon")).rejects.toMatchObject({ status: 400 });
  });

  it("answers 404 for a month outside the plan's range", async () => {
    mockMonthRange.mockResolvedValue({
      first: new Date("2026-01-01T00:00:00Z"),
      last: new Date("2027-01-01T00:00:00Z"),
    } as never);
    await expect(loadPlanMonth(user, "budget-1", "2020-01-01")).rejects.toMatchObject({ status: 404 });
  });
});

describe("findMonthCategory", () => {
  const month = { categories: [{ id: "cat-1", name: "Food" }] } as never;

  it("returns the category, or 404", () => {
    expect(findMonthCategory(month, "cat-1")).toEqual({ id: "cat-1", name: "Food" });
    expect(() => findMonthCategory(month, "cat-x")).toThrow(expect.objectContaining({ status: 404 }));
  });
});
