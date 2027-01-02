import { prisma } from "@/lib/prisma";
import { createLoanCategory, LOAN_PAYMENTS_GROUP, unpairLoanCategory } from "./loanCategories";
import { currentBudgetMonth } from "./budgetMonth";

// The audited* helpers run for real against this client, standing in for
// the transaction's `tx`.
jest.mock("@/lib/prisma", () => ({
  prisma: {
    categoryGroup: { findFirst: jest.fn(), create: jest.fn() },
    category: { findFirst: jest.fn(), create: jest.fn(), findUnique: jest.fn(), update: jest.fn() },
    categoryTarget: { create: jest.fn() },
    auditEntry: { create: jest.fn(), createMany: jest.fn() },
  },
}));

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(prisma.category.findFirst).mockResolvedValue(null);
  jest.mocked(prisma.categoryGroup.create).mockResolvedValue({ id: "group-loans", name: LOAN_PAYMENTS_GROUP, sortOrder: 3 } as never);
  jest.mocked(prisma.category.create).mockResolvedValue({ id: "cat-home", name: "Home", sortOrder: 0 } as never);
  jest.mocked(prisma.categoryTarget.create).mockResolvedValue({ id: "target-1" } as never);
});

describe("createLoanCategory (ADR 0050, ADR 0052)", () => {
  it("creates the Loan Payments group when missing, a category paired with the loan, and its debt payment target", async () => {
    jest.mocked(prisma.categoryGroup.findFirst)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ sortOrder: 2 } as never);

    await createLoanCategory(prisma, {
      budgetId: "budget-1",
      actorId: "user-1",
      account: { id: "home", name: "Home", minimumPayment: 1_500_000 },
    });

    expect(prisma.categoryGroup.create).toHaveBeenCalledWith({
      data: { budgetId: "budget-1", name: LOAN_PAYMENTS_GROUP, sortOrder: 3 },
    });
    expect(prisma.category.create).toHaveBeenCalledWith({
      data: { categoryGroupId: "group-loans", name: "Home", sortOrder: 0, loanForAccountId: "home" },
    });
    expect(prisma.categoryTarget.create).toHaveBeenCalledWith({
      data: {
        categoryId: "cat-home",
        startMonth: currentBudgetMonth(),
        kind: "SET_ASIDE",
        cadence: "MONTHLY",
        amount: 1_500_000,
        dueDay: 31,
      },
    });
  });

  it("reuses an existing Loan Payments group, and sets no target without a monthly payment", async () => {
    jest.mocked(prisma.categoryGroup.findFirst).mockResolvedValue({ id: "group-loans" } as never);

    await createLoanCategory(prisma, {
      budgetId: "budget-1",
      actorId: "user-1",
      account: { id: "car", name: "Car", minimumPayment: 0 },
    });

    expect(prisma.categoryGroup.create).not.toHaveBeenCalled();
    expect(prisma.categoryTarget.create).not.toHaveBeenCalled();
  });
});

describe("unpairLoanCategory (ADR 0054)", () => {
  it("clears the pairing and records it in the audit trail", async () => {
    jest.mocked(prisma.category.findUnique).mockResolvedValue({ id: "cat-home" } as never);

    await unpairLoanCategory(prisma, { budgetId: "budget-1", actorId: "user-1", accountId: "home" });

    expect(prisma.category.update).toHaveBeenCalledWith({ where: { id: "cat-home" }, data: { loanForAccountId: null } });
    expect(prisma.auditEntry.create).toHaveBeenCalled();
  });

  it("does nothing for a loan with no paired category", async () => {
    jest.mocked(prisma.category.findUnique).mockResolvedValue(null);

    await unpairLoanCategory(prisma, { budgetId: "budget-1", actorId: "user-1", accountId: "car" });

    expect(prisma.category.update).not.toHaveBeenCalled();
  });
});
