import {
  assertNotOwnedBySplit,
  createSplitLines,
  deleteSplitLines,
  moveSplitLinesDate,
} from "@/app/(app)/accounts/splitTransactions";
import { findTransferLinkCandidates } from "@/app/(app)/accounts/transfers";
import { prisma } from "@/lib/prisma";
import { assertCategoryUsable } from "@/lib/systemCategories";

// The audit, ledger and Transfer helpers run for real against this client,
// which stands in for the action's `tx`.
jest.mock("@/lib/prisma", () => ({
  prisma: {
    account: { findFirst: jest.fn(), update: jest.fn() },
    transaction: {
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      deleteMany: jest.fn(),
      findMany: jest.fn(),
    },
    auditEntry: { create: jest.fn(), createMany: jest.fn() },
  },
}));
jest.mock("@/lib/systemCategories", () => ({ assertCategoryUsable: jest.fn() }));

const tx = prisma as never;
const transactionCreate = jest.mocked(prisma.transaction.create);
const accountUpdate = jest.mocked(prisma.account.update);
const auditCreate = jest.mocked(prisma.auditEntry.create);
const auditMany = jest.mocked(prisma.auditEntry.createMany);

const date = new Date("2026-12-05T00:00:00Z");
const parent = { id: "split-1", accountId: "checking", date, onBudget: true };

function auditEntries() {
  return [
    ...auditCreate.mock.calls.map((call) => call[0].data),
    ...auditMany.mock.calls.flatMap((call) => call[0]!.data as object[]),
  ] as { entityId: string; action: string; changes: Record<string, [unknown, unknown]> }[];
}

let nextId = 0;
beforeEach(() => {
  jest.clearAllMocks();
  nextId = 0;
  jest.mocked(assertCategoryUsable).mockResolvedValue(undefined);
  transactionCreate.mockImplementation((async (args: { data: object }) => ({
    id: `t-${++nextId}`,
    ...args.data,
  })) as never);
});

describe("createSplitLines (#244 / ADR 0016)", () => {
  it("writes each line under the parent, with its date, and moves no balance", async () => {
    const others = await createSplitLines(tx, {
      budgetId: "budget-1",
      actorId: "user-1",
      parent,
      lines: [
        { categoryId: "groceries", transferAccountId: null, memo: "Food", amount: -60_000 },
        { categoryId: "household", transferAccountId: null, memo: null, amount: -40_000 },
      ],
    });

    expect(others).toEqual([]);
    expect(transactionCreate.mock.calls.map((call) => call[0].data)).toEqual([
      {
        accountId: "checking",
        payeeId: null,
        categoryId: "groceries",
        date,
        amount: -60_000,
        memo: "Food",
        parentTransactionId: "split-1",
      },
      {
        accountId: "checking",
        payeeId: null,
        categoryId: "household",
        date,
        amount: -40_000,
        memo: null,
        parentTransactionId: "split-1",
      },
    ]);
    expect(assertCategoryUsable).toHaveBeenCalledWith(tx, "groceries", {
      budgetId: "budget-1",
      accountId: "checking",
    });
    expect(accountUpdate).not.toHaveBeenCalled();
    for (const entry of auditEntries()) {
      expect(entry.action).toBe("created");
      expect(entry.changes.parentTransactionId).toEqual([null, "split-1"]);
    }
  });

  it("pairs an on ↔ on Transfer line with a top-level row in the other account, no category", async () => {
    jest.mocked(prisma.account.findFirst).mockResolvedValue({
      id: "savings",
      name: "Savings",
      onBudget: true,
      closed: false,
    } as never);

    const others = await createSplitLines(tx, {
      budgetId: "budget-1",
      actorId: "user-1",
      parent,
      lines: [{ categoryId: null, transferAccountId: "savings", memo: "Save", amount: -25_000 }],
    });

    expect(others).toEqual(["savings"]);
    expect(prisma.account.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "savings", budgetId: "budget-1", closed: false, NOT: { id: "checking" } },
      }),
    );
    expect(transactionCreate.mock.calls.map((call) => call[0].data)).toEqual([
      expect.objectContaining({ accountId: "checking", amount: -25_000, categoryId: null, parentTransactionId: "split-1" }),
      expect.not.objectContaining({ parentTransactionId: expect.anything() }),
    ]);
    expect(transactionCreate.mock.calls[1][0].data).toMatchObject({ accountId: "savings", amount: 25_000, categoryId: null });
    // Only the other account's balance moves; the parent already carries this line.
    expect(accountUpdate).toHaveBeenCalledTimes(1);
    expect(accountUpdate).toHaveBeenCalledWith({
      where: { id: "savings" },
      data: { balance: { increment: 25_000 } },
    });
  });

  it("categorizes the on-budget side of an on ↔ off Transfer line", async () => {
    jest.mocked(prisma.account.findFirst).mockResolvedValue({
      id: "brokerage",
      name: "Brokerage",
      onBudget: false,
      closed: false,
    } as never);

    await createSplitLines(tx, {
      budgetId: "budget-1",
      actorId: "user-1",
      parent,
      lines: [{ categoryId: "investing", transferAccountId: "brokerage", memo: null, amount: -10_000 }],
    });

    expect(transactionCreate.mock.calls[0][0].data).toMatchObject({ accountId: "checking", categoryId: "investing" });
    expect(transactionCreate.mock.calls[1][0].data).toMatchObject({ accountId: "brokerage", categoryId: null });
  });

  it("refuses an on ↔ off Transfer line without a category", async () => {
    jest.mocked(prisma.account.findFirst).mockResolvedValue({
      id: "brokerage",
      name: "Brokerage",
      onBudget: false,
      closed: false,
    } as never);

    await expect(
      createSplitLines(tx, {
        budgetId: "budget-1",
        actorId: "user-1",
        parent,
        lines: [{ categoryId: null, transferAccountId: "brokerage", memo: null, amount: -10_000 }],
      }),
    ).rejects.toThrow(/Categorize the on-budget side/);
  });

  it("refuses a Transfer line to an account that isn't open in the budget", async () => {
    jest.mocked(prisma.account.findFirst).mockResolvedValue(null);
    await expect(
      createSplitLines(tx, {
        budgetId: "budget-1",
        actorId: "user-1",
        parent,
        lines: [{ categoryId: null, transferAccountId: "gone", memo: null, amount: -1_000 }],
      }),
    ).rejects.toThrow("Transfer account not found");
  });
});

describe("deleteSplitLines (#244)", () => {
  it("deletes the lines and their Transfer counterparts, audited, backing out only the counterparts", async () => {
    jest.mocked(prisma.transaction.findMany).mockResolvedValue([
      { id: "line-1", accountId: "checking", amount: -60_000, date, categoryId: "groceries", memo: null, transferTransaction: null },
      {
        id: "line-2",
        accountId: "checking",
        amount: -40_000,
        date,
        categoryId: null,
        memo: null,
        transferTransaction: { id: "twin-2", accountId: "savings", amount: 40_000, date, payeeId: null, categoryId: null, memo: null },
      },
    ] as never);

    const others = await deleteSplitLines(tx, { budgetId: "budget-1", actorId: "user-1", parentId: "split-1" });

    expect(others).toEqual(["savings"]);
    expect(prisma.transaction.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["line-1", "line-2", "twin-2"] } },
      data: { transferTransactionId: null },
    });
    expect(prisma.transaction.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["line-1", "line-2", "twin-2"] } } });
    expect(auditEntries().map((e) => [e.entityId, e.action])).toEqual([
      ["line-1", "deleted"],
      ["line-2", "deleted"],
      ["twin-2", "deleted"],
    ]);
    expect(auditEntries()[1].changes.parentTransactionId).toEqual(["split-1", null]);
    expect(accountUpdate).toHaveBeenCalledTimes(1);
    expect(accountUpdate).toHaveBeenCalledWith({
      where: { id: "savings" },
      data: { balance: { increment: -40_000 } },
    });
  });

  it("does nothing for a transaction that isn't split", async () => {
    jest.mocked(prisma.transaction.findMany).mockResolvedValue([]);
    await expect(
      deleteSplitLines(tx, { budgetId: "budget-1", actorId: "user-1", parentId: "plain" }),
    ).resolves.toEqual([]);
    expect(prisma.transaction.deleteMany).not.toHaveBeenCalled();
  });
});

describe("moveSplitLinesDate (#244)", () => {
  it("moves every line and counterpart to the parent's new date, audited", async () => {
    const newDate = new Date("2026-12-10T00:00:00Z");
    jest.mocked(prisma.transaction.findMany).mockResolvedValue([
      { id: "line-1", date, transferTransaction: null },
      { id: "line-2", date, transferTransaction: { id: "twin-2", date } },
    ] as never);

    await moveSplitLinesDate(tx, { budgetId: "budget-1", actorId: "user-1", parentId: "split-1", date: newDate });

    expect(prisma.transaction.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["line-1", "line-2", "twin-2"] } },
      data: { date: newDate },
    });
    expect(auditEntries().map((e) => e.entityId)).toEqual(["line-1", "line-2", "twin-2"]);
  });
});

describe("assertNotOwnedBySplit (#244)", () => {
  it("refuses a line and a split Transfer's counterpart, and allows anything else", () => {
    expect(() => assertNotOwnedBySplit({ parentTransactionId: "split-1", transferTransaction: null })).toThrow(
      /from the split/,
    );
    expect(() =>
      assertNotOwnedBySplit({
        parentTransactionId: null,
        transferTransaction: { parentTransactionId: "split-1", account: { name: "Checking" } },
      }),
    ).toThrow("This is part of a split in Checking. Edit or delete it there.");
    expect(() =>
      assertNotOwnedBySplit({
        parentTransactionId: null,
        transferTransaction: { parentTransactionId: null, account: { name: "Savings" } },
      }),
    ).not.toThrow();
  });
});

describe("findTransferLinkCandidates (#244)", () => {
  it("offers only top-level rows that aren't splits", async () => {
    jest.mocked(prisma.transaction.findMany).mockResolvedValue([]);

    await findTransferLinkCandidates(tx, { otherAccountId: "savings", amount: -25_000, date });

    expect(prisma.transaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ accountId: "savings", parentTransactionId: null, splitLines: { none: {} } }),
      }),
    );
  });
});
