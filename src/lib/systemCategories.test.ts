import {
  assertCategoryUsable,
  assertNotSystem,
  categoryUsableError,
  readyToAssignCategoryId,
  seedCreditCardInterest,
  seedSystemCategories,
} from "@/lib/systemCategories";

/** A stub client standing in for both `prisma` and a transaction's `tx`. */
function stubDb() {
  return {
    categoryGroup: {
      create: jest.fn(({ data }) => Promise.resolve({ id: "group-inflow", ...data })),
    },
    category: {
      create: jest.fn(({ data }) => Promise.resolve({ id: "category-rta", ...data })),
      findFirstOrThrow: jest.fn(),
      findUnique: jest.fn(),
    },
    account: { findUniqueOrThrow: jest.fn() },
    auditEntry: { createMany: jest.fn(), create: jest.fn() },
  };
}

const onBudget = { budgetId: "budget-1", accountOnBudget: true };
const offBudget = { budgetId: "budget-1", accountOnBudget: false };

describe("seedSystemCategories", () => {
  it("creates the Inflow group first in sort order, its one Ready to Assign category, and audits both", async () => {
    const db = stubDb();

    await seedSystemCategories(db as never, { budgetId: "budget-1", actorId: "user-1" });

    expect(db.categoryGroup.create).toHaveBeenCalledWith({
      data: { budgetId: "budget-1", name: "Inflow", sortOrder: -1, systemKind: "INFLOW" },
    });
    expect(db.category.create).toHaveBeenCalledWith({
      data: {
        categoryGroupId: "group-inflow",
        name: "Inflow: Ready to Assign",
        sortOrder: 0,
        systemKind: "READY_TO_ASSIGN",
      },
    });
    const audited = [...db.auditEntry.createMany.mock.calls.flatMap(([args]) => args.data)];
    expect(audited).toEqual([
      expect.objectContaining({ entityType: "CATEGORY_GROUP", entityId: "group-inflow", action: "created" }),
      expect.objectContaining({ entityType: "CATEGORY", entityId: "category-rta", action: "created" }),
    ]);
  });
});

describe("readyToAssignCategoryId", () => {
  it("looks the category up by its system marker within the budget, not by name", async () => {
    const db = stubDb();
    db.category.findFirstOrThrow.mockResolvedValue({ id: "category-rta" });

    await expect(readyToAssignCategoryId(db as never, "budget-1")).resolves.toBe("category-rta");
    expect(db.category.findFirstOrThrow).toHaveBeenCalledWith({
      where: { systemKind: "READY_TO_ASSIGN", categoryGroup: { budgetId: "budget-1" } },
      select: { id: true },
    });
  });
});

describe("assertNotSystem", () => {
  it.each([null, undefined])("allows an ordinary row (%p)", (kind) => {
    expect(() => assertNotSystem(kind)).not.toThrow();
  });

  it.each(["INFLOW", "READY_TO_ASSIGN"] as const)("refuses a %s row", (kind) => {
    expect(() => assertNotSystem(kind)).toThrow("Inflow: Ready to Assign can't be changed");
  });

  it("refuses the Credit Card Payments group on its own terms", () => {
    expect(() => assertNotSystem("CREDIT_CARD_PAYMENTS")).toThrow("Credit Card Payments can't be changed");
  });
});

describe("categoryUsableError", () => {
  const ordinary = { budgetId: "budget-1", systemKind: null };
  const readyToAssign = { budgetId: "budget-1", systemKind: "READY_TO_ASSIGN" as const };

  it("allows an ordinary category on any account of its own budget", () => {
    expect(categoryUsableError(ordinary, onBudget)).toBeNull();
    expect(categoryUsableError(ordinary, offBudget)).toBeNull();
  });

  it("allows Inflow: Ready to Assign on an on-budget account", () => {
    expect(categoryUsableError(readyToAssign, onBudget)).toBeNull();
  });

  it("refuses Inflow: Ready to Assign on an off-budget account, which never counts as income", () => {
    expect(categoryUsableError(readyToAssign, offBudget)).toEqual({ key: "readyToAssignOffBudget" });
  });

  it("refuses a Payment Category on any transaction", () => {
    expect(categoryUsableError({ ...ordinary, paymentForAccountId: "visa" }, onBudget)).toEqual({
      key: "paymentCategoryOnTransaction",
    });
  });

  it("refuses a category from another budget, or one that doesn't exist", () => {
    expect(categoryUsableError({ ...ordinary, budgetId: "budget-2" }, onBudget)).toEqual({
      key: "categoryNotFound",
    });
    expect(categoryUsableError(null, onBudget)).toEqual({ key: "categoryNotFound" });
  });
});

describe("assertCategoryUsable", () => {
  const where = { budgetId: "budget-1", accountId: "account-1" };

  it("always allows uncategorized, without a lookup", async () => {
    const db = stubDb();
    await expect(assertCategoryUsable(db as never, null, where)).resolves.toBeUndefined();
    expect(db.category.findUnique).not.toHaveBeenCalled();
    expect(db.account.findUniqueOrThrow).not.toHaveBeenCalled();
  });

  it("throws categoryUsableError's reason for the loaded category and account", async () => {
    const db = stubDb();
    db.category.findUnique.mockResolvedValue({
      systemKind: "READY_TO_ASSIGN",
      categoryGroup: { budgetId: "budget-1" },
    });

    db.account.findUniqueOrThrow.mockResolvedValue({ onBudget: false });
    await expect(assertCategoryUsable(db as never, "category-rta", where)).rejects.toThrow(
      "can only be used on an on-budget account",
    );
    expect(db.account.findUniqueOrThrow).toHaveBeenCalledWith({
      where: { id: "account-1" },
      select: { onBudget: true },
    });

    db.account.findUniqueOrThrow.mockResolvedValue({ onBudget: true });
    await expect(assertCategoryUsable(db as never, "category-rta", where)).resolves.toBeUndefined();
  });

  it("refuses an id that doesn't exist", async () => {
    const db = stubDb();
    db.category.findUnique.mockResolvedValue(null);
    db.account.findUniqueOrThrow.mockResolvedValue({ onBudget: true });
    await expect(assertCategoryUsable(db as never, "missing", where)).rejects.toThrow("Category not found");
  });
});

describe("Credit Card Interest (ADR 0046)", () => {
  const interest = { budgetId: "budget-1", systemKind: "CREDIT_CARD_INTEREST" as const };

  it("seeds its own group, last in the pickers, with its one category, and audits both", async () => {
    const db = stubDb();

    await seedCreditCardInterest(db as never, { budgetId: "budget-1", actorId: "user-1" });

    expect(db.categoryGroup.create).toHaveBeenCalledWith({
      data: { budgetId: "budget-1", name: "Credit Card Interest", sortOrder: 100_000, systemKind: "CREDIT_CARD_INTEREST" },
    });
    expect(db.category.create).toHaveBeenCalledWith({
      data: { categoryGroupId: "group-inflow", name: "Credit Card Interest", sortOrder: 0, systemKind: "CREDIT_CARD_INTEREST" },
    });
    expect(db.auditEntry.createMany.mock.calls[0][0].data).toHaveLength(2);
  });

  it("is allowed only on an on-budget card or line of credit", () => {
    expect(categoryUsableError(interest, { ...onBudget, accountType: "CREDIT_CARD" })).toBeNull();
    expect(categoryUsableError(interest, { ...onBudget, accountType: "LINE_OF_CREDIT" })).toBeNull();
    expect(categoryUsableError(interest, { ...onBudget, accountType: "CHECKING" })).toEqual({ key: "interestOnCardsOnly" });
    expect(categoryUsableError(interest, { ...offBudget, accountType: "CREDIT_CARD" })).toEqual({ key: "interestOnCardsOnly" });
  });

  it("reads the account's type before allowing it on a transaction", async () => {
    const db = stubDb();
    db.category.findUnique.mockResolvedValue({ systemKind: "CREDIT_CARD_INTEREST", categoryGroup: { budgetId: "budget-1" } });
    db.account.findUniqueOrThrow.mockImplementation(({ select }) =>
      Promise.resolve(select.type ? { type: "CHECKING" } : { onBudget: true }),
    );
    await expect(
      assertCategoryUsable(db as never, "interest", { budgetId: "budget-1", accountId: "account-1" }),
    ).rejects.toThrow("Credit Card Interest can only be used on an on-budget credit card or line of credit");
  });

  it("can't be edited like the other system rows", () => {
    expect(() => assertNotSystem("CREDIT_CARD_INTEREST")).toThrow("Credit Card Interest can't be changed");
  });
});
