import { saveSplitTransaction } from "@/app/(app)/accounts/splitActions";
import { prisma } from "@/lib/prisma";
import { requireAccountAccess, requireBudgetAccess } from "@/lib/authorization";
import { applyBalanceDelta } from "./ledger";
import { createSplitLines, deleteSplitLines } from "./splitTransactions";

jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("@/lib/auth", () => ({ getCurrentUser: jest.fn() }));
jest.mock("@/lib/authorization", () => ({
  requireAccountAccess: jest.fn(),
  requireBudgetAccess: jest.fn(),
}));
jest.mock("./ledger", () => ({
  applyBalanceDelta: jest.fn(),
  findOrCreatePayee: jest.fn(() => Promise.resolve("payee-costco")),
}));
jest.mock("./splitTransactions", () => ({
  ...jest.requireActual("./splitTransactions"),
  createSplitLines: jest.fn(),
  deleteSplitLines: jest.fn(),
}));
jest.mock("@/lib/prisma", () => ({
  prisma: {
    account: { findUniqueOrThrow: jest.fn() },
    transaction: { create: jest.fn(), update: jest.fn(), findUniqueOrThrow: jest.fn() },
    auditEntry: { create: jest.fn(), createMany: jest.fn() },
    $transaction: jest.fn(),
  },
}));

function form(fields: Record<string, string>): FormData {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) formData.set(key, value);
  return formData;
}

const groceriesAndHousehold = JSON.stringify([
  { categoryId: "groceries", transferAccountId: "", memo: "Food", amount: -60 },
  { categoryId: "household", transferAccountId: "", memo: "", amount: -40 },
]);

const existing = {
  accountId: "checking",
  amount: -100_000,
  date: new Date("2026-12-01T00:00:00Z"),
  payeeId: "payee-costco",
  categoryId: "groceries",
  memo: null,
  transferTransactionId: null,
  parentTransactionId: null,
  transferTransaction: null,
  account: { budgetId: "budget-1", onBudget: true },
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(prisma.$transaction).mockImplementation(((fn: (tx: unknown) => unknown) => fn(prisma)) as never);
  jest.mocked(requireAccountAccess).mockResolvedValue({ user: { id: "user-1" }, budgetId: "budget-1" } as never);
  jest.mocked(requireBudgetAccess).mockResolvedValue({ user: { id: "user-1" } } as never);
  jest.mocked(prisma.account.findUniqueOrThrow).mockResolvedValue({ onBudget: true } as never);
  jest.mocked(prisma.transaction.create).mockResolvedValue({ id: "split-1" } as never);
  jest.mocked(createSplitLines).mockResolvedValue([]);
  jest.mocked(deleteSplitLines).mockResolvedValue([]);
});

describe("saveSplitTransaction: new split (#244 / ADR 0016)", () => {
  it("creates an uncategorized parent with the total, moves the balance once, then writes the lines", async () => {
    await saveSplitTransaction(
      form({
        accountId: "checking",
        date: "2026-12-05",
        payeeName: "Costco",
        memo: "Weekly shop",
        amount: "-100",
        lines: groceriesAndHousehold,
      }),
    );

    expect(prisma.transaction.create).toHaveBeenCalledWith({
      data: {
        accountId: "checking",
        payeeId: "payee-costco",
        categoryId: null,
        date: new Date("2026-12-05"),
        amount: -100_000,
        memo: "Weekly shop",
      },
    });
    expect(applyBalanceDelta).toHaveBeenCalledTimes(1);
    expect(applyBalanceDelta).toHaveBeenCalledWith(prisma, "checking", -100_000);
    expect(createSplitLines).toHaveBeenCalledWith(prisma, {
      budgetId: "budget-1",
      actorId: "user-1",
      parent: { id: "split-1", accountId: "checking", date: new Date("2026-12-05"), onBudget: true },
      lines: [
        { categoryId: "groceries", transferAccountId: null, memo: "Food", amount: -60_000 },
        { categoryId: "household", transferAccountId: null, memo: null, amount: -40_000 },
      ],
    });
  });

  it("refuses lines that don't add up to the total, writing nothing", async () => {
    await expect(
      saveSplitTransaction(
        form({ accountId: "checking", date: "2026-12-05", amount: "-100.01", lines: groceriesAndHousehold }),
      ),
    ).rejects.toThrow(/add up/);
    expect(prisma.transaction.create).not.toHaveBeenCalled();
  });

  it("refuses a single line and a Transfer payee", async () => {
    const oneLine = JSON.stringify([{ categoryId: "groceries", amount: -100 }]);
    await expect(
      saveSplitTransaction(form({ accountId: "checking", date: "2026-12-05", amount: "-100", lines: oneLine })),
    ).rejects.toThrow(/at least two/);
    await expect(
      saveSplitTransaction(
        form({
          accountId: "checking",
          date: "2026-12-05",
          payeeName: "Transfer: Savings",
          amount: "-100",
          lines: groceriesAndHousehold,
        }),
      ),
    ).rejects.toThrow(/can't be a Transfer/);
    expect(prisma.transaction.create).not.toHaveBeenCalled();
  });
});

describe("saveSplitTransaction: Starting Balance (#244)", () => {
  it("refuses to split a Starting Balance, new or existing", async () => {
    const fields = { date: "2026-12-01", amount: "-100", lines: groceriesAndHousehold };
    await expect(
      saveSplitTransaction(form({ ...fields, accountId: "checking", payeeName: "Starting Balance" })),
    ).rejects.toThrow("A Starting Balance can't be split.");

    jest.mocked(prisma.transaction.findUniqueOrThrow).mockResolvedValueOnce({
      ...existing,
      payee: { name: "Starting Balance" },
    } as never);
    await expect(saveSplitTransaction(form({ ...fields, transactionId: "txn-1" }))).rejects.toThrow(
      "A Starting Balance can't be split.",
    );
    expect(prisma.transaction.create).not.toHaveBeenCalled();
    expect(prisma.transaction.update).not.toHaveBeenCalled();
  });
});

describe("saveSplitTransaction: an existing transaction (#244)", () => {
  it("splits it: replaces any lines, uncategorizes the parent and applies the amount change", async () => {
    jest.mocked(prisma.transaction.findUniqueOrThrow).mockResolvedValue({ ...existing, amount: -90_000 } as never);
    jest.mocked(deleteSplitLines).mockResolvedValue(["savings"]);

    await saveSplitTransaction(
      form({
        transactionId: "txn-1",
        date: "2026-12-01",
        payeeName: "Costco",
        amount: "-100",
        lines: groceriesAndHousehold,
      }),
    );

    expect(deleteSplitLines).toHaveBeenCalledWith(prisma, { budgetId: "budget-1", actorId: "user-1", parentId: "txn-1" });
    expect(prisma.transaction.update).toHaveBeenCalledWith({
      where: { id: "txn-1" },
      data: expect.objectContaining({ categoryId: null, amount: -100_000 }),
    });
    expect(applyBalanceDelta).toHaveBeenCalledWith(prisma, "checking", -10_000);
    expect(createSplitLines).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({ parent: expect.objectContaining({ id: "txn-1", accountId: "checking" }) }),
    );
  });

  it("refuses to split a Transfer, a line, or a split Transfer's counterpart", async () => {
    const fields = { transactionId: "txn-1", date: "2026-12-01", amount: "-100", lines: groceriesAndHousehold };

    jest.mocked(prisma.transaction.findUniqueOrThrow).mockResolvedValueOnce({ ...existing, transferTransactionId: "twin" } as never);
    await expect(saveSplitTransaction(form(fields))).rejects.toThrow(/can't be a Transfer/);

    jest.mocked(prisma.transaction.findUniqueOrThrow).mockResolvedValueOnce({ ...existing, parentTransactionId: "split-9" } as never);
    await expect(saveSplitTransaction(form(fields))).rejects.toThrow(/from the split/);

    jest.mocked(prisma.transaction.findUniqueOrThrow).mockResolvedValueOnce({
      ...existing,
      transferTransactionId: "line-9",
      transferTransaction: { parentTransactionId: "split-9", account: { name: "Checking" } },
    } as never);
    await expect(saveSplitTransaction(form(fields))).rejects.toThrow(/part of a split in Checking/);

    expect(prisma.transaction.update).not.toHaveBeenCalled();
  });
});
