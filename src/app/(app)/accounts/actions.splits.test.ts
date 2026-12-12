import {
  checkImportDuplicates,
  deleteTransaction,
  deleteTransactions,
  reconcileTransaction,
  unreconcileTransaction,
  updateTransaction,
} from "@/app/(app)/accounts/actions";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { requireBudgetAccess, requireTransactionAccess } from "@/lib/authorization";
import { assertCategoryUsable } from "@/lib/systemCategories";
import { applyBalanceDelta } from "./ledger";
import { deleteSplitLines, moveSplitLinesDate } from "./splitTransactions";

jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("@/lib/auth", () => ({ getCurrentUser: jest.fn() }));
jest.mock("@/lib/budget", () => ({ getCurrentBudget: jest.fn() }));
jest.mock("@/lib/authorization", () => ({
  accessibleBudgetWhere: jest.fn(() => ({})),
  requireAccountAccess: jest.fn(),
  requireBudgetAccess: jest.fn(),
  requireTransactionAccess: jest.fn(),
}));
jest.mock("@/lib/systemCategories", () => ({
  assertCategoryUsable: jest.fn(),
  readyToAssignCategoryId: jest.fn(),
}));
jest.mock("./ledger", () => ({
  applyBalanceDelta: jest.fn(),
  applyBalanceDeltas: jest.fn(),
  findOrCreatePayee: jest.fn(() => Promise.resolve("payee-1")),
}));
jest.mock("./splitTransactions", () => ({
  ...jest.requireActual("./splitTransactions"),
  deleteSplitLines: jest.fn(),
  moveSplitLinesDate: jest.fn(),
}));
jest.mock("@/lib/prisma", () => ({
  prisma: {
    transaction: {
      update: jest.fn(),
      updateMany: jest.fn(),
      delete: jest.fn(),
      deleteMany: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      findMany: jest.fn(),
    },
    auditEntry: { create: jest.fn(), createMany: jest.fn() },
    $transaction: jest.fn(),
  },
}));

function form(fields: Record<string, string>): FormData {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) formData.set(key, value);
  return formData;
}

const split = {
  accountId: "checking",
  amount: -100_000,
  date: new Date("2026-12-01T00:00:00Z"),
  payeeId: "payee-1",
  categoryId: null,
  memo: null,
  transferTransactionId: null,
  parentTransactionId: null,
  transferTransaction: null,
  account: { budgetId: "budget-1", onBudget: true },
  _count: { splitLines: 2 },
};

const counterpart = {
  ...split,
  accountId: "savings",
  amount: 25_000,
  payeeId: null,
  transferTransactionId: "line-2",
  transferTransaction: { parentTransactionId: "split-1", account: { name: "Checking" } },
  _count: { splitLines: 0 },
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(prisma.$transaction).mockImplementation(((fn: (tx: unknown) => unknown) => fn(prisma)) as never);
  jest.mocked(requireBudgetAccess).mockResolvedValue({ user: { id: "user-1" } } as never);
  jest.mocked(getCurrentUser).mockResolvedValue({ id: "user-1" } as never);
  jest.mocked(assertCategoryUsable).mockResolvedValue(undefined);
  jest.mocked(deleteSplitLines).mockResolvedValue(["savings"]);
});

describe("updateTransaction on a split (#244 / ADR 0016)", () => {
  it("collapses the split when a category is chosen: lines go, the parent takes the category", async () => {
    jest.mocked(prisma.transaction.findUniqueOrThrow).mockResolvedValue(split as never);

    await updateTransaction(form({ transactionId: "split-1", categoryId: "groceries" }));

    expect(deleteSplitLines).toHaveBeenCalledWith(prisma, { budgetId: "budget-1", actorId: "user-1", parentId: "split-1" });
    expect(prisma.transaction.update).toHaveBeenCalledWith({
      where: { id: "split-1" },
      data: { categoryId: "groceries" },
    });
  });

  it("moves the lines when only the date changes, and keeps them", async () => {
    jest.mocked(prisma.transaction.findUniqueOrThrow).mockResolvedValue(split as never);

    await updateTransaction(form({ transactionId: "split-1", date: "2026-12-10", payeeName: "Costco" }));

    expect(deleteSplitLines).not.toHaveBeenCalled();
    expect(moveSplitLinesDate).toHaveBeenCalledWith(prisma, {
      budgetId: "budget-1",
      actorId: "user-1",
      parentId: "split-1",
      date: new Date("2026-12-10"),
    });
  });

  it("refuses a new amount without new lines, and a Transfer payee", async () => {
    jest.mocked(prisma.transaction.findUniqueOrThrow).mockResolvedValue(split as never);
    await expect(updateTransaction(form({ transactionId: "split-1", amount: "-120" }))).rejects.toThrow(
      /split's lines/,
    );
    await expect(
      updateTransaction(form({ transactionId: "split-1", payeeName: "Transfer: Savings" })),
    ).rejects.toThrow(/can't be a Transfer/);
    expect(prisma.transaction.update).not.toHaveBeenCalled();
    expect(applyBalanceDelta).not.toHaveBeenCalled();
  });

  it("refuses an edit to a split Transfer's counterpart from the other account", async () => {
    jest.mocked(prisma.transaction.findUniqueOrThrow).mockResolvedValue(counterpart as never);
    await expect(updateTransaction(form({ transactionId: "twin-2", memo: "x" }))).rejects.toThrow(
      "This is part of a split in Checking. Edit or delete it there.",
    );
  });
});

describe("deleting a split (#244)", () => {
  it("deletes its lines (and counterparts) before the parent, and backs the parent out of the balance", async () => {
    jest.mocked(prisma.transaction.findUniqueOrThrow).mockResolvedValue(split as never);

    await deleteTransaction(form({ transactionId: "split-1" }));

    expect(deleteSplitLines).toHaveBeenCalledWith(prisma, { budgetId: "budget-1", actorId: "user-1", parentId: "split-1" });
    expect(prisma.transaction.delete).toHaveBeenCalledWith({ where: { id: "split-1" } });
    expect(applyBalanceDelta).toHaveBeenCalledWith(prisma, "checking", 100_000);
  });

  it("refuses to delete a split Transfer's counterpart directly", async () => {
    jest.mocked(prisma.transaction.findUniqueOrThrow).mockResolvedValue(counterpart as never);
    await expect(deleteTransaction(form({ transactionId: "twin-2" }))).rejects.toThrow(/part of a split in Checking/);
    expect(prisma.transaction.delete).not.toHaveBeenCalled();
  });

  it("bulk delete clears each selected split's lines, and refuses a counterpart in the selection", async () => {
    jest.mocked(prisma.transaction.findMany).mockResolvedValueOnce([{ id: "split-1", ...split }] as never);
    await deleteTransactions(form({ transactionIds: JSON.stringify(["split-1"]) }));
    expect(deleteSplitLines).toHaveBeenCalledWith(prisma, { budgetId: "budget-1", actorId: "user-1", parentId: "split-1" });
    expect(prisma.transaction.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["split-1"] } } });

    jest.mocked(prisma.transaction.findMany).mockResolvedValueOnce([{ id: "twin-2", ...counterpart }] as never);
    await expect(deleteTransactions(form({ transactionIds: JSON.stringify(["twin-2"]) }))).rejects.toThrow(
      /part of a split in Checking/,
    );
  });
});

describe("per-row actions skip a split's lines (#244)", () => {
  it("refuses to reconcile or unreconcile a line: its cleared status is the split's", async () => {
    jest.mocked(requireTransactionAccess).mockResolvedValue({ user: { id: "user-1" }, budgetId: "budget-1" } as never);
    jest.mocked(prisma.transaction.findUniqueOrThrow).mockResolvedValue({
      accountId: "checking",
      cleared: "CLEARED",
      parentTransactionId: "split-1",
    } as never);

    await expect(reconcileTransaction(form({ transactionId: "line-1" }))).rejects.toThrow(/from the split/);
    await expect(unreconcileTransaction(form({ transactionId: "line-1" }))).rejects.toThrow(/from the split/);
    expect(prisma.transaction.update).not.toHaveBeenCalled();
  });

  it("checks import duplicates against top-level rows only", async () => {
    jest.mocked(prisma.transaction.findMany).mockResolvedValue([]);

    await checkImportDuplicates(
      form({ accountId: "checking", rows: JSON.stringify([{ date: "2026-12-01", payeeName: "Costco", memo: "", amount: -100 }]) }),
    );

    expect(prisma.transaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ accountId: "checking", parentTransactionId: null }) }),
    );
  });
});
