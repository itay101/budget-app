import { deleteCategory } from "@/app/(app)/budget/actions";
import { prisma } from "@/lib/prisma";
import { requireCategoryAccess } from "@/lib/authorization";
import { DELETE_CATEGORY_CHANGED, DELETE_CATEGORY_NEEDS_REPLACEMENT } from "@/lib/categoryMerge";
import { PAYMENT_CATEGORY_DELETE } from "@/lib/paymentCategories";

jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("@/lib/auth", () => ({ getCurrentUser: jest.fn() }));
jest.mock("@/lib/authorization", () => ({
  requireCategoryAccess: jest.fn(),
  requireCategoryGroupAccess: jest.fn(),
}));
jest.mock("@/lib/budget", () => ({
  getBudgetMonthRows: jest.fn(),
  getCurrentBudget: jest.fn(),
  requireNavigableMonth: jest.fn(),
}));
// The audit helpers run for real against this client, standing in for
// both `prisma` and the transaction's `tx`.
jest.mock("@/lib/prisma", () => ({
  prisma: {
    category: { findUniqueOrThrow: jest.fn(), delete: jest.fn() },
    transaction: { findMany: jest.fn(), updateMany: jest.fn(), count: jest.fn() },
    categoryMonth: { findMany: jest.fn(), update: jest.fn(), delete: jest.fn() },
    categoryTarget: { findMany: jest.fn() },
    categoryTargetSnooze: { findMany: jest.fn() },
    scheduledTransaction: { findMany: jest.fn(), updateMany: jest.fn(), count: jest.fn() },
    auditEntry: { create: jest.fn(), createMany: jest.fn() },
    $transaction: jest.fn(),
  },
}));

const may = new Date(Date.UTC(2026, 4, 1));
const june = new Date(Date.UTC(2026, 5, 1));

type Access = { budgetId: string; systemKind: string | null; paymentForAccountId: string | null };
const categories: Record<string, Access> = {
  old: { budgetId: "budget-1", systemKind: null, paymentForAccountId: null },
  rent: { budgetId: "budget-1", systemKind: null, paymentForAccountId: null },
  inflow: { budgetId: "budget-1", systemKind: "READY_TO_ASSIGN", paymentForAccountId: null },
  card: { budgetId: "budget-1", systemKind: null, paymentForAccountId: "visa" },
  elsewhere: { budgetId: "budget-2", systemKind: null, paymentForAccountId: null },
};

const categoryMonths = jest.mocked(prisma.categoryMonth.findMany);
const transactions = jest.mocked(prisma.transaction.findMany);
const auditMany = jest.mocked(prisma.auditEntry.createMany);
const auditCreate = jest.mocked(prisma.auditEntry.create);

function form(categoryId: string, replacementCategoryId?: string) {
  const formData = new FormData();
  formData.set("categoryId", categoryId);
  if (replacementCategoryId) formData.set("replacementCategoryId", replacementCategoryId);
  return formData;
}

/** Every audit entry written, from createMany batches and single creates. */
function auditEntries() {
  return [
    ...auditMany.mock.calls.flatMap((call) => call[0]!.data as object[]),
    ...auditCreate.mock.calls.map((call) => call[0].data as object),
  ] as { entityType: string; entityId: string; action: string; changes: Record<string, [unknown, unknown]> }[];
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(requireCategoryAccess).mockImplementation((async (id: string) => {
    const access = categories[id];
    if (!access) throw new Error("Category not found");
    return { user: { id: "user-1" }, ...access };
  }) as never);
  jest.mocked(prisma.$transaction).mockImplementation(((fn: (tx: unknown) => unknown) => fn(prisma)) as never);
  jest.mocked(prisma.category.findUniqueOrThrow).mockResolvedValue({
    name: "Old",
    categoryGroupId: "g-1",
    sortOrder: 2,
    hidden: true,
  } as never);
  transactions.mockResolvedValue([]);
  jest.mocked(prisma.transaction.count).mockResolvedValue(0);
  categoryMonths.mockResolvedValue([]);
  jest.mocked(prisma.categoryTarget.findMany).mockResolvedValue([]);
  jest.mocked(prisma.categoryTargetSnooze.findMany).mockResolvedValue([]);
  jest.mocked(prisma.scheduledTransaction.findMany).mockResolvedValue([]);
  jest.mocked(prisma.scheduledTransaction.count).mockResolvedValue(0);
});

describe("deleteCategory guards (ADR 0012)", () => {
  it("refuses Inflow: Ready to Assign", async () => {
    await expect(deleteCategory(form("inflow"))).rejects.toThrow();
    expect(prisma.category.delete).not.toHaveBeenCalled();
  });

  it("refuses a Payment Category", async () => {
    await expect(deleteCategory(form("card"))).rejects.toThrow(PAYMENT_CATEGORY_DELETE);
    expect(prisma.category.delete).not.toHaveBeenCalled();
  });

  it.each([
    ["the category itself", "old"],
    ["Inflow: Ready to Assign", "inflow"],
    ["a category in another budget", "elsewhere"],
  ])("refuses %s as the replacement", async (_label, replacement) => {
    transactions.mockResolvedValue([{ id: "t-1" }] as never);
    await expect(deleteCategory(form("old", replacement))).rejects.toThrow();
    expect(prisma.transaction.updateMany).not.toHaveBeenCalled();
    expect(prisma.category.delete).not.toHaveBeenCalled();
  });

  it("refuses when transactions exist but no replacement was given, as from a stale dialog", async () => {
    transactions.mockResolvedValue([{ id: "t-1" }] as never);
    await expect(deleteCategory(form("old"))).rejects.toThrow(DELETE_CATEGORY_NEEDS_REPLACEMENT);
    expect(prisma.transaction.updateMany).not.toHaveBeenCalled();
    expect(prisma.category.delete).not.toHaveBeenCalled();
  });
});

describe("deleteCategory without transactions", () => {
  it("deletes the category and its assignments, which return to Ready to Assign", async () => {
    categoryMonths.mockResolvedValue([
      { id: "cm-may", month: may, budgeted: 50_000 },
      { id: "cm-june", month: june, budgeted: 70_000 },
    ] as never);
    jest.mocked(prisma.categoryTarget.findMany).mockResolvedValue([
      { id: "tg-1", startMonth: may, kind: "MONTHLY", cadence: "MONTHLY", amount: 50_000, weekday: null, dueDay: null, dueDate: null },
    ] as never);
    jest.mocked(prisma.categoryTargetSnooze.findMany).mockResolvedValue([{ id: "sn-1", month: june }] as never);

    await deleteCategory(form("old"));

    expect(prisma.transaction.updateMany).not.toHaveBeenCalled();
    expect(prisma.categoryMonth.update).not.toHaveBeenCalled();
    expect(prisma.category.delete).toHaveBeenCalledWith({ where: { id: "old" } });

    const entries = auditEntries();
    expect(entries.map((e) => [e.entityType, e.entityId, e.action])).toEqual([
      ["CATEGORY_MONTH", "cm-may", "deleted"],
      ["CATEGORY_MONTH", "cm-june", "deleted"],
      ["CATEGORY_TARGET", "tg-1", "deleted"],
      ["CATEGORY_TARGET_SNOOZE", "sn-1", "deleted"],
      ["CATEGORY", "old", "deleted"],
    ]);
    expect(entries[0].changes.budgeted).toEqual([50_000, null]);
    expect(entries[4].changes).toEqual({
      name: ["Old", null],
      categoryGroupId: ["g-1", null],
      sortOrder: [2, null],
      hidden: [true, null],
    });
  });

  it("ignores a replacement when there's nothing to move", async () => {
    await deleteCategory(form("old", "rent"));
    expect(prisma.transaction.updateMany).not.toHaveBeenCalled();
    expect(prisma.category.delete).toHaveBeenCalledWith({ where: { id: "old" } });
  });
});

describe("deleteCategory with a replacement", () => {
  beforeEach(() => {
    transactions.mockResolvedValue([{ id: "t-1" }, { id: "t-2" }] as never);
    categoryMonths.mockImplementation((async ({ where }: { where: { categoryId: string } }) =>
      where.categoryId === "old"
        ? [
            { id: "old-may", month: may, budgeted: 50_000 },
            { id: "old-june", month: june, budgeted: 20_000 },
          ]
        : [{ id: "rent-may", month: may, budgeted: 30_000 }]) as never);
  });

  it("re-points every transaction and merges each month's assignment", async () => {
    await deleteCategory(form("old", "rent"));

    expect(prisma.transaction.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["t-1", "t-2"] } },
      data: { categoryId: "rent" },
    });
    // May: both have a row, so $50 + $30 = $80 on the replacement's row.
    expect(prisma.categoryMonth.update).toHaveBeenCalledWith({ where: { id: "rent-may" }, data: { budgeted: 80_000 } });
    expect(prisma.categoryMonth.delete).toHaveBeenCalledWith({ where: { id: "old-may" } });
    // June: only the deleted category has a row, so it moves.
    expect(prisma.categoryMonth.update).toHaveBeenCalledWith({ where: { id: "old-june" }, data: { categoryId: "rent" } });
    expect(prisma.category.delete).toHaveBeenCalledWith({ where: { id: "old" } });
  });

  it("writes one audit entry per changed row", async () => {
    await deleteCategory(form("old", "rent"));

    const entries = auditEntries();
    expect(entries.map((e) => [e.entityType, e.entityId, e.action])).toEqual([
      ["TRANSACTION", "t-1", "updated"],
      ["TRANSACTION", "t-2", "updated"],
      ["CATEGORY_MONTH", "old-june", "updated"],
      ["CATEGORY_MONTH", "rent-may", "updated"],
      ["CATEGORY_MONTH", "old-may", "deleted"],
      ["CATEGORY", "old", "deleted"],
    ]);
    expect(entries[0].changes).toEqual({ categoryId: ["old", "rent"] });
    expect(entries[2].changes).toEqual({ categoryId: ["old", "rent"] });
    expect(entries[3].changes).toEqual({ budgeted: [30_000, 80_000] });
    expect(entries[5].changes.replacementCategoryId).toEqual(["rent", null]);
  });

  it("accepts a Payment Category as the replacement", async () => {
    await deleteCategory(form("old", "card"));
    expect(prisma.transaction.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["t-1", "t-2"] } },
      data: { categoryId: "card" },
    });
  });

  it("leaves the replacement's own target alone", async () => {
    await deleteCategory(form("old", "rent"));
    for (const [args] of jest.mocked(prisma.categoryTarget.findMany).mock.calls) {
      expect(args).toMatchObject({ where: { categoryId: "old" } });
    }
    for (const [args] of jest.mocked(prisma.categoryTargetSnooze.findMany).mock.calls) {
      expect(args).toMatchObject({ where: { categoryId: "old" } });
    }
  });

  it("refuses, rolling back, when a transaction was added during the delete", async () => {
    jest.mocked(prisma.transaction.count).mockResolvedValue(1);
    await expect(deleteCategory(form("old", "rent"))).rejects.toThrow(DELETE_CATEGORY_CHANGED);
    expect(prisma.category.delete).not.toHaveBeenCalled();
  });
});

describe("deleteCategory and Scheduled Transactions (#243 / ADR 0015)", () => {
  beforeEach(() => {
    jest.mocked(prisma.scheduledTransaction.findMany).mockResolvedValue([{ id: "s-1" }] as never);
  });

  it("re-points schedules to the replacement, audited", async () => {
    transactions.mockResolvedValue([{ id: "t-1" }] as never);

    await deleteCategory(form("old", "rent"));

    expect(prisma.scheduledTransaction.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["s-1"] } },
      data: { categoryId: "rent" },
    });
    expect(auditEntries()).toContainEqual(
      expect.objectContaining({
        entityType: "SCHEDULED_TRANSACTION",
        entityId: "s-1",
        action: "updated",
        changes: { categoryId: ["old", "rent"] },
      }),
    );
    expect(prisma.category.delete).toHaveBeenCalled();
  });

  it("makes schedules Uncategorized when there's no replacement (no transactions)", async () => {
    await deleteCategory(form("old"));

    expect(prisma.scheduledTransaction.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["s-1"] } },
      data: { categoryId: null },
    });
    expect(auditEntries()).toContainEqual(
      expect.objectContaining({ entityType: "SCHEDULED_TRANSACTION", changes: { categoryId: ["old", null] } }),
    );
  });

  it("refuses, rolling back, when a schedule was added during the delete", async () => {
    jest.mocked(prisma.scheduledTransaction.count).mockResolvedValue(1);
    await expect(deleteCategory(form("old"))).rejects.toThrow(DELETE_CATEGORY_CHANGED);
    expect(prisma.category.delete).not.toHaveBeenCalled();
  });
});
