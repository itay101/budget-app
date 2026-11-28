import {
  auditedDelete,
  auditedUpdate,
  recordAuditEntry,
} from "./audit";
import {
  DELETE_INVALID_REPLACEMENT,
  DELETE_NEEDS_REPLACEMENT,
  PAYMENT_CATEGORY_DELETE,
  buildDeleteReplacementGroups,
  deleteCategoryInTx,
  previewDeleteCategory,
} from "./deleteCategory";

jest.mock("./audit", () => ({
  auditedCreate: jest.fn(async (p: { apply: () => Promise<unknown> }) => p.apply()),
  auditedUpdate: jest.fn(async (p: { apply: () => Promise<unknown> }) => p.apply()),
  auditedDelete: jest.fn(async (p: { apply: () => Promise<unknown> }) => p.apply()),
  diffFields: jest.requireActual("./audit").diffFields,
  recordAuditEntry: jest.fn(async () => undefined),
}));

const may = new Date(Date.UTC(2026, 4, 1));
const june = new Date(Date.UTC(2026, 5, 1));

function categoryRow(
  over: Partial<{
    id: string;
    name: string;
    sortOrder: number;
    hidden: boolean;
    systemKind: "READY_TO_ASSIGN" | null;
    paymentForAccountId: string | null;
    categoryGroupId: string;
  }> = {},
) {
  return {
    id: "food",
    name: "Food",
    sortOrder: 0,
    hidden: false,
    systemKind: null,
    paymentForAccountId: null,
    categoryGroupId: "group-1",
    ...over,
  };
}

function makeTx(over: {
  category?: ReturnType<typeof categoryRow>;
  replacement?: {
    systemKind: "READY_TO_ASSIGN" | null;
    budgetId: string;
  } | null;
  transactions?: { id: string; categoryId: string }[];
  months?: { id: string; categoryId: string; month: Date; budgeted: number }[];
  replacementMonths?: { id: string; budgeted: number; month: Date }[];
  targets?: Record<string, unknown>[];
  snoozes?: Record<string, unknown>[];
} = {}) {
  const category = over.category ?? categoryRow();
  const transactions = over.transactions ?? [];
  const months = over.months ?? [];
  const replacementMonths = over.replacementMonths ?? [];
  const targets = over.targets ?? [];
  const snoozes = over.snoozes ?? [];
  const replacement =
    over.replacement === undefined
      ? { systemKind: null, budgetId: "budget-1" }
      : over.replacement;

  const categoryMonthFindUnique = jest.fn(
    ({
      where: {
        categoryId_month: { categoryId, month },
      },
    }: {
      where: { categoryId_month: { categoryId: string; month: Date } };
    }) => {
      const hit = replacementMonths.find(
        (row) => row.month.getTime() === month.getTime() && categoryId === "rent",
      );
      return Promise.resolve(hit ? { id: hit.id, budgeted: hit.budgeted } : null);
    },
  );

  return {
    category: {
      findUniqueOrThrow: jest.fn().mockResolvedValue(category),
      findUnique: jest.fn().mockImplementation(({ where: { id } }: { where: { id: string } }) => {
        if (id === category.id) return Promise.resolve(category);
        if (id === "rent" && replacement) {
          return Promise.resolve({
            systemKind: replacement.systemKind,
            categoryGroup: { budgetId: replacement.budgetId },
          });
        }
        return Promise.resolve(null);
      }),
      delete: jest.fn().mockResolvedValue(category),
    },
    transaction: {
      count: jest.fn().mockResolvedValue(transactions.length),
      findMany: jest.fn().mockResolvedValue(transactions),
      update: jest.fn().mockResolvedValue({}),
    },
    categoryMonth: {
      findMany: jest.fn().mockResolvedValue(months),
      findUnique: categoryMonthFindUnique,
      update: jest.fn().mockResolvedValue({}),
      delete: jest.fn().mockResolvedValue({}),
    },
    categoryTarget: {
      findMany: jest.fn().mockResolvedValue(targets),
      delete: jest.fn().mockResolvedValue({}),
    },
    categoryTargetSnooze: {
      findMany: jest.fn().mockResolvedValue(snoozes),
      delete: jest.fn().mockResolvedValue({}),
    },
  };
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe("buildDeleteReplacementGroups", () => {
  it("keeps visible categories in their groups and puts hidden ones under Hidden", () => {
    expect(
      buildDeleteReplacementGroups(
        [
          {
            id: "bills",
            name: "Bills",
            categories: [
              { id: "rent", name: "Rent" },
              { id: "hidden-util", name: "Utilities" },
            ],
          },
          {
            id: "fun",
            name: "Fun",
            categories: [{ id: "dining", name: "Dining" }],
          },
        ],
        [{ id: "hidden-util", name: "Utilities" }],
      ),
    ).toEqual([
      {
        id: "bills",
        name: "Bills",
        categories: [{ id: "rent", name: "Rent" }],
      },
      {
        id: "fun",
        name: "Fun",
        categories: [{ id: "dining", name: "Dining" }],
      },
      {
        id: "__hidden__",
        name: "Hidden",
        categories: [{ id: "hidden-util", name: "Utilities" }],
      },
    ]);
  });
});

describe("previewDeleteCategory", () => {
  it("sums assigned milliunits and counts months and transactions", async () => {
    const tx = {
      category: {
        findUniqueOrThrow: jest.fn().mockResolvedValue({ id: "food", name: "Food" }),
      },
      transaction: { count: jest.fn().mockResolvedValue(3) },
      categoryMonth: {
        findMany: jest.fn().mockResolvedValue([{ budgeted: 50_000 }, { budgeted: 20_000 }]),
      },
    };

    await expect(previewDeleteCategory(tx as never, "food")).resolves.toEqual({
      categoryId: "food",
      name: "Food",
      transactionCount: 3,
      assignedMilliunits: 70_000,
      assignedMonthCount: 2,
    });
  });
});

describe("deleteCategoryInTx", () => {
  it("refuses Inflow: Ready to Assign", async () => {
    const tx = makeTx({
      category: categoryRow({ systemKind: "READY_TO_ASSIGN", name: "Inflow: Ready to Assign" }),
    });
    await expect(
      deleteCategoryInTx(tx as never, {
        budgetId: "budget-1",
        actorId: "user-1",
        categoryId: "food",
        replacementCategoryId: null,
      }),
    ).rejects.toThrow("Inflow: Ready to Assign can't be changed");
    expect(tx.category.delete).not.toHaveBeenCalled();
  });

  it("refuses a Payment Category", async () => {
    const tx = makeTx({
      category: categoryRow({ paymentForAccountId: "visa", name: "Visa" }),
    });
    await expect(
      deleteCategoryInTx(tx as never, {
        budgetId: "budget-1",
        actorId: "user-1",
        categoryId: "food",
        replacementCategoryId: null,
      }),
    ).rejects.toThrow(PAYMENT_CATEGORY_DELETE);
    expect(tx.category.delete).not.toHaveBeenCalled();
  });

  it("refuses a delete with transactions and no replacement", async () => {
    const tx = makeTx({
      transactions: [{ id: "t1", categoryId: "food" }],
    });
    await expect(
      deleteCategoryInTx(tx as never, {
        budgetId: "budget-1",
        actorId: "user-1",
        categoryId: "food",
        replacementCategoryId: null,
      }),
    ).rejects.toThrow(DELETE_NEEDS_REPLACEMENT);
    expect(tx.category.delete).not.toHaveBeenCalled();
  });

  it("refuses Inflow: Ready to Assign as the replacement", async () => {
    const tx = makeTx({
      transactions: [{ id: "t1", categoryId: "food" }],
      replacement: { systemKind: "READY_TO_ASSIGN", budgetId: "budget-1" },
    });
    await expect(
      deleteCategoryInTx(tx as never, {
        budgetId: "budget-1",
        actorId: "user-1",
        categoryId: "food",
        replacementCategoryId: "rent",
      }),
    ).rejects.toThrow(DELETE_INVALID_REPLACEMENT);
  });

  it("with no transactions, drops CategoryMonths so money returns to Ready to Assign", async () => {
    const tx = makeTx({
      months: [
        { id: "cm-may", categoryId: "food", month: may, budgeted: 50_000 },
        { id: "cm-june", categoryId: "food", month: june, budgeted: 10_000 },
      ],
      targets: [
        {
          id: "target-1",
          categoryId: "food",
          startMonth: may,
          kind: "MONTHLY",
          cadence: "MONTHLY",
          amount: 50_000,
          weekday: null,
          dueDay: null,
          dueDate: null,
        },
      ],
      snoozes: [{ id: "snooze-1", categoryId: "food", month: may }],
    });

    await deleteCategoryInTx(tx as never, {
      budgetId: "budget-1",
      actorId: "user-1",
      categoryId: "food",
      replacementCategoryId: null,
    });

    expect(auditedDelete).toHaveBeenCalledWith(
      expect.objectContaining({
        entityType: "CATEGORY_MONTH",
        entityId: "cm-may",
        before: expect.objectContaining({ budgeted: 50_000 }),
      }),
    );
    expect(auditedDelete).toHaveBeenCalledWith(
      expect.objectContaining({
        entityType: "CATEGORY_MONTH",
        entityId: "cm-june",
      }),
    );
    expect(auditedDelete).toHaveBeenCalledWith(
      expect.objectContaining({ entityType: "CATEGORY_TARGET", entityId: "target-1" }),
    );
    expect(auditedDelete).toHaveBeenCalledWith(
      expect.objectContaining({
        entityType: "CATEGORY_TARGET_SNOOZE",
        entityId: "snooze-1",
      }),
    );
    expect(tx.category.delete).toHaveBeenCalledWith({ where: { id: "food" } });
    expect(recordAuditEntry).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        entityType: "CATEGORY",
        entityId: "food",
        action: "deleted",
        changes: expect.objectContaining({
          name: ["Food", null],
        }),
      }),
    );
    const categoryAudit = jest.mocked(recordAuditEntry).mock.calls.find(
      ([, entry]) => entry.entityType === "CATEGORY",
    )?.[1];
    expect(categoryAudit?.changes).not.toHaveProperty("replacementCategoryId");
    expect(auditedUpdate).not.toHaveBeenCalled();
  });

  it("ignores a supplied replacement when there are no transactions", async () => {
    const tx = makeTx({
      months: [{ id: "cm-may", categoryId: "food", month: may, budgeted: 5_000 }],
    });

    await deleteCategoryInTx(tx as never, {
      budgetId: "budget-1",
      actorId: "user-1",
      categoryId: "food",
      replacementCategoryId: "rent",
    });

    expect(tx.category.findUnique).not.toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "rent" } }),
    );
    expect(tx.transaction.findMany).not.toHaveBeenCalled();
    expect(auditedDelete).toHaveBeenCalledWith(
      expect.objectContaining({ entityType: "CATEGORY_MONTH", entityId: "cm-may" }),
    );
  });

  it("merges transactions and CategoryMonths into the replacement, auditing each row", async () => {
    const tx = makeTx({
      transactions: [
        { id: "t1", categoryId: "food" },
        { id: "t2", categoryId: "food" },
      ],
      months: [
        { id: "cm-food-may", categoryId: "food", month: may, budgeted: 50_000 },
        { id: "cm-food-june", categoryId: "food", month: june, budgeted: 20_000 },
      ],
      replacementMonths: [{ id: "cm-rent-may", month: may, budgeted: 30_000 }],
    });

    await deleteCategoryInTx(tx as never, {
      budgetId: "budget-1",
      actorId: "user-1",
      categoryId: "food",
      replacementCategoryId: "rent",
    });

    expect(auditedUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        entityType: "TRANSACTION",
        entityId: "t1",
        before: { categoryId: "food" },
        after: { categoryId: "rent" },
      }),
    );
    expect(auditedUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        entityType: "TRANSACTION",
        entityId: "t2",
      }),
    );
    // May: both have a row → add onto replacement, delete food's.
    expect(auditedUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        entityType: "CATEGORY_MONTH",
        entityId: "cm-rent-may",
        before: { budgeted: 30_000 },
        after: { budgeted: 80_000 },
      }),
    );
    expect(auditedDelete).toHaveBeenCalledWith(
      expect.objectContaining({
        entityType: "CATEGORY_MONTH",
        entityId: "cm-food-may",
      }),
    );
    // June: only food has a row → move categoryId.
    expect(auditedUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        entityType: "CATEGORY_MONTH",
        entityId: "cm-food-june",
        before: { categoryId: "food" },
        after: { categoryId: "rent" },
      }),
    );
    expect(recordAuditEntry).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        entityType: "CATEGORY",
        entityId: "food",
        action: "deleted",
        changes: expect.objectContaining({
          replacementCategoryId: [null, "rent"],
        }),
      }),
    );
  });

  it("allows a Payment Category as the replacement", async () => {
    const tx = makeTx({
      transactions: [{ id: "t1", categoryId: "food" }],
      replacement: { systemKind: null, budgetId: "budget-1" },
    });
    // findUnique for rent returns payment-capable category (no systemKind).
    await expect(
      deleteCategoryInTx(tx as never, {
        budgetId: "budget-1",
        actorId: "user-1",
        categoryId: "food",
        replacementCategoryId: "rent",
      }),
    ).resolves.toBeUndefined();
    expect(tx.category.delete).toHaveBeenCalled();
  });
});
