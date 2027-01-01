import {
  createTransaction,
  deleteTransaction,
  updateAccount,
  updateTransaction,
} from "@/app/(app)/accounts/actions";
import { prisma } from "@/lib/prisma";
import { requireAccountAccess, requireBudgetAccess } from "@/lib/authorization";
import { assertCategoryUsable } from "@/lib/systemCategories";
import { applyBalanceDelta, applyBalanceDeltas } from "./ledger";

jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("@/lib/auth", () => ({ getCurrentUser: jest.fn() }));
jest.mock("@/lib/budget", () => ({ getCurrentBudget: jest.fn() }));
jest.mock("@/lib/authorization", () => ({
  accessibleBudgetWhere: jest.fn(),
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
jest.mock("@/lib/prisma", () => ({
  prisma: {
    account: {
      create: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
    },
    transaction: {
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      delete: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
    },
    category: { findUnique: jest.fn(), update: jest.fn() },
    scheduledTransaction: { count: jest.fn(), findMany: jest.fn(), deleteMany: jest.fn() },
    auditEntry: { create: jest.fn(), createMany: jest.fn() },
    $transaction: jest.fn(),
  },
}));

const transactionCreate = jest.mocked(prisma.transaction.create);
const transactionUpdate = jest.mocked(prisma.transaction.update);
const accountFindUnique = jest.mocked(prisma.account.findUniqueOrThrow);
const accountFindFirst = jest.mocked(prisma.account.findFirst);

function form(fields: Record<string, string>): FormData {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) formData.set(key, value);
  return formData;
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(assertCategoryUsable).mockResolvedValue(undefined);
  jest.mocked(prisma.$transaction).mockImplementation(((fn: (tx: unknown) => unknown) =>
    fn(prisma)) as never);
  jest.mocked(requireAccountAccess).mockResolvedValue({
    user: { id: "user-1" },
    budgetId: "budget-1",
  } as never);
  jest.mocked(requireBudgetAccess).mockResolvedValue({
    user: { id: "user-1" },
    budgetId: "budget-1",
  } as never);
  jest.mocked(prisma.auditEntry.create).mockResolvedValue({} as never);
  jest.mocked(prisma.auditEntry.createMany).mockResolvedValue({} as never);
});

describe("createTransaction as a Transfer (ADR 0007)", () => {
  beforeEach(() => {
    accountFindUnique.mockResolvedValue({ onBudget: true } as never);
    accountFindFirst.mockResolvedValue({
      id: "savings-1",
      name: "Savings",
      onBudget: true,
      closed: false,
    } as never);
    let n = 0;
    transactionCreate.mockImplementation((({ data }: { data: object }) => {
      n += 1;
      return Promise.resolve({ id: `txn-${n}`, ...data });
    }) as never);
    transactionUpdate.mockResolvedValue({} as never);
  });

  it("creates two linked rows with opposite amounts and no categories for on ↔ on", async () => {
    await createTransaction(
      form({
        accountId: "checking-1",
        date: "2026-11-15",
        payeeName: "Transfer: Savings",
        amount: "-25",
        memo: "move",
      }),
    );

    expect(transactionCreate).toHaveBeenCalledTimes(2);
    expect(transactionCreate).toHaveBeenNthCalledWith(1, {
      data: expect.objectContaining({
        accountId: "checking-1",
        payeeId: null,
        categoryId: null,
        amount: -25_000,
        memo: "move",
      }),
    });
    expect(transactionCreate).toHaveBeenNthCalledWith(2, {
      data: expect.objectContaining({
        accountId: "savings-1",
        payeeId: null,
        categoryId: null,
        amount: 25_000,
        memo: "move",
      }),
    });
    expect(transactionUpdate).toHaveBeenCalledWith({
      where: { id: "txn-1" },
      data: { transferTransactionId: "txn-2" },
    });
    expect(transactionUpdate).toHaveBeenCalledWith({
      where: { id: "txn-2" },
      data: { transferTransactionId: "txn-1" },
    });
    expect(applyBalanceDeltas).toHaveBeenCalled();
  });

  it("requires a category on the on-budget side of an on ↔ off transfer", async () => {
    accountFindFirst.mockResolvedValue({
      id: "card-1",
      name: "Credit Card",
      onBudget: false,
      closed: false,
    } as never);

    await expect(
      createTransaction(
        form({
          accountId: "checking-1",
          date: "2026-11-15",
          payeeName: "Transfer: Credit Card",
          amount: "-40",
        }),
      ),
    ).rejects.toThrow(/Categorize the on-budget side/);
  });

  it("categorizes the on-budget side of an on ↔ off transfer", async () => {
    accountFindFirst.mockResolvedValue({
      id: "card-1",
      name: "Credit Card",
      onBudget: false,
      closed: false,
    } as never);

    await createTransaction(
      form({
        accountId: "checking-1",
        date: "2026-11-15",
        payeeName: "Transfer: Credit Card",
        categoryId: "cat-payment",
        amount: "-40",
      }),
    );

    expect(transactionCreate).toHaveBeenNthCalledWith(1, {
      data: expect.objectContaining({
        categoryId: "cat-payment",
        amount: -40_000,
      }),
    });
    expect(transactionCreate).toHaveBeenNthCalledWith(2, {
      data: expect.objectContaining({
        accountId: "card-1",
        categoryId: null,
        amount: 40_000,
      }),
    });
  });
});

describe("updateTransaction mirrors Transfer fields", () => {
  it("mirrors date, amount (negated) and memo onto the twin", async () => {
    accountFindFirst.mockResolvedValue({
      id: "savings-1",
      name: "Savings",
      onBudget: true,
      closed: false,
    } as never);
    jest.mocked(prisma.transaction.findUniqueOrThrow)
      .mockResolvedValueOnce({
        accountId: "checking-1",
        amount: -25_000,
        date: new Date("2026-11-15"),
        payeeId: null,
        categoryId: null,
        memo: "old",
        transferTransactionId: "txn-2",
        account: { budgetId: "budget-1", onBudget: true },
      } as never)
      .mockResolvedValueOnce({
        id: "txn-2",
        accountId: "savings-1",
        amount: 25_000,
        date: new Date("2026-11-15"),
        categoryId: null,
        memo: "old",
        payeeId: null,
        account: { onBudget: true, name: "Savings" },
      } as never);
    transactionUpdate.mockResolvedValue({} as never);

    await updateTransaction(
      form({
        transactionId: "txn-1",
        date: "2026-11-16",
        payeeName: "Transfer: Savings",
        memo: "new memo",
        amount: "-30",
        categoryId: "",
      }),
    );

    expect(transactionUpdate).toHaveBeenCalledWith({
      where: { id: "txn-1" },
      data: expect.objectContaining({
        date: new Date("2026-11-16"),
        memo: "new memo",
        amount: -30_000,
      }),
    });
    expect(transactionUpdate).toHaveBeenCalledWith({
      where: { id: "txn-2" },
      data: expect.objectContaining({
        date: new Date("2026-11-16"),
        memo: "new memo",
        amount: 30_000,
      }),
    });
  });
});

describe("deleteTransaction deletes both Transfer rows", () => {
  it("deletes the twin and adjusts both balances", async () => {
    jest.mocked(prisma.transaction.findUniqueOrThrow)
      .mockResolvedValueOnce({
        accountId: "checking-1",
        amount: -25_000,
        date: new Date("2026-11-15"),
        payeeId: null,
        categoryId: null,
        memo: null,
        transferTransactionId: "txn-2",
        account: { budgetId: "budget-1" },
      } as never)
      .mockResolvedValueOnce({
        id: "txn-2",
        accountId: "savings-1",
        amount: 25_000,
        date: new Date("2026-11-15"),
        payeeId: null,
        categoryId: null,
        memo: null,
        transferTransactionId: "txn-1",
      } as never);
    transactionUpdate.mockResolvedValue({} as never);
    jest.mocked(prisma.transaction.delete).mockResolvedValue({} as never);

    await deleteTransaction(form({ transactionId: "txn-1" }));

    expect(prisma.transaction.delete).toHaveBeenCalledWith({
      where: { id: "txn-1" },
    });
    expect(prisma.transaction.delete).toHaveBeenCalledWith({
      where: { id: "txn-2" },
    });
    expect(applyBalanceDeltas).toHaveBeenCalled();
  });
});

describe("updateAccount: the type decides on budget (ADR 0050)", () => {
  it("refuses an on budget change on its own", async () => {
    accountFindUnique.mockResolvedValue({
      name: "Checking",
      type: "CHECKING",
      onBudget: true,
      closed: false,
    } as never);

    await expect(
      updateAccount(form({ accountId: "checking-1", onBudget: "false" })),
    ).rejects.toThrow(/On budget follows the account type/);
    expect(prisma.account.update).not.toHaveBeenCalled();
  });

  it("refuses a type change that moves the account off budget once it has any transaction", async () => {
    accountFindUnique.mockResolvedValue({
      name: "Checking",
      type: "CHECKING",
      onBudget: true,
      closed: false,
    } as never);
    jest.mocked(prisma.transaction.count).mockResolvedValue(1);

    await expect(
      updateAccount(form({ accountId: "checking-1", type: "OTHER" })),
    ).rejects.toThrow(/On budget can't be changed/);
  });
});

describe("updateAccount and Scheduled Transactions (#243 / ADR 0015)", () => {
  const checking = { name: "Checking", type: "CHECKING", onBudget: true, closed: false };

  it("refuses a type change that moves on budget while the account has schedules", async () => {
    accountFindUnique.mockResolvedValue(checking as never);
    jest.mocked(prisma.transaction.count).mockResolvedValue(0);
    jest.mocked(prisma.scheduledTransaction.count).mockResolvedValue(1);

    await expect(
      updateAccount(form({ accountId: "checking-1", type: "OTHER" })),
    ).rejects.toThrow(/scheduled transactions/);
    expect(prisma.scheduledTransaction.count).toHaveBeenCalledWith({
      where: { OR: [{ accountId: "checking-1" }, { transferAccountId: "checking-1" }] },
    });
    expect(prisma.account.update).not.toHaveBeenCalled();
  });

  it("deletes the schedules touching an account as it's closed", async () => {
    accountFindUnique.mockResolvedValue(checking as never);
    jest.mocked(prisma.scheduledTransaction.findMany).mockResolvedValue([
      { id: "own", accountId: "checking-1", transferAccountId: null },
    ] as never);

    await updateAccount(form({ accountId: "checking-1", closed: "true" }));

    expect(prisma.scheduledTransaction.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ["own"] } },
    });
  });
});

describe("updateAccount: closing a loan (ADR 0054)", () => {
  it("unpairs the loan's category as the loan closes, and leaves the category in place", async () => {
    accountFindUnique.mockResolvedValue({ name: "Home", type: "MORTGAGE", onBudget: false, closed: false } as never);
    jest.mocked(prisma.scheduledTransaction.findMany).mockResolvedValue([] as never);
    jest.mocked(prisma.category.findUnique).mockResolvedValue({ id: "cat-home" } as never);

    await updateAccount(form({ accountId: "home", closed: "true" }));

    expect(prisma.category.findUnique).toHaveBeenCalledWith({
      where: { loanForAccountId: "home" },
      select: { id: true },
    });
    expect(prisma.category.update).toHaveBeenCalledWith({
      where: { id: "cat-home" },
      data: { loanForAccountId: null },
    });
  });
});
