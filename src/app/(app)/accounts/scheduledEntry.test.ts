import {
  ENTRY_BATCH_SIZE,
  deleteSchedulesTouchingAccount,
  enterDueScheduledTransactions,
  enterOccurrence,
  type ScheduleForEntry,
} from "@/app/(app)/accounts/scheduledEntry";
import { prisma } from "@/lib/prisma";

// The audit and ledger helpers run for real against this client, standing
// in for both `prisma` and the transaction's `tx`.
// ADR 0051's loan charges have tests of their own.
jest.mock("./loanCharges", () => ({ enterDueLoanCharges: jest.fn() }));
jest.mock("@/lib/prisma", () => ({
  prisma: {
    scheduledTransaction: {
      findMany: jest.fn(),
      updateMany: jest.fn(),
      deleteMany: jest.fn(),
    },
    transaction: { create: jest.fn(), update: jest.fn() },
    account: { update: jest.fn() },
    auditEntry: { create: jest.fn(), createMany: jest.fn() },
    $transaction: jest.fn(),
  },
}));

const d = (iso: string) => new Date(`${iso}T00:00:00Z`);

function schedule(overrides: Partial<ScheduleForEntry> = {}): ScheduleForEntry {
  return {
    id: "s-1",
    budgetId: "budget-1",
    accountId: "checking",
    payeeId: "gym",
    categoryId: "fitness",
    amount: -10_000,
    memo: "Gym",
    frequency: "WEEKLY",
    anchorDate: d("2026-11-21"),
    nextDate: d("2026-11-21"),
    createdById: "creator",
    account: { onBudget: true },
    transferAccount: null,
    ...overrides,
  };
}

const updateMany = jest.mocked(prisma.scheduledTransaction.updateMany);
const deleteMany = jest.mocked(prisma.scheduledTransaction.deleteMany);
const transactionCreate = jest.mocked(prisma.transaction.create);
const auditCreate = jest.mocked(prisma.auditEntry.create);
const auditMany = jest.mocked(prisma.auditEntry.createMany);

function auditEntries() {
  return [
    ...auditCreate.mock.calls.map((call) => call[0].data),
    ...auditMany.mock.calls.flatMap((call) => call[0]!.data as object[]),
  ] as { entityType: string; entityId: string; action: string; actorId: string; changes: Record<string, [unknown, unknown]> }[];
}

let nextId = 0;
beforeEach(() => {
  jest.clearAllMocks();
  nextId = 0;
  jest.mocked(prisma.$transaction).mockImplementation(((fn: (tx: unknown) => unknown) => fn(prisma)) as never);
  updateMany.mockResolvedValue({ count: 1 });
  deleteMany.mockResolvedValue({ count: 1 });
  transactionCreate.mockImplementation((async (args: { data: object }) => ({
    id: `t-${++nextId}`,
    transferTransactionId: null,
    ...args.data,
  })) as never);
});

describe("enterDueScheduledTransactions (#243 / ADR 0015)", () => {
  it("enters every missed occurrence with its own date, audited under the schedule's creator", async () => {
    jest.mocked(prisma.scheduledTransaction.findMany).mockResolvedValue([schedule()] as never);

    const entered = await enterDueScheduledTransactions("budget-1", d("2026-12-05"));

    expect(entered).toBe(3);
    expect(prisma.scheduledTransaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { budgetId: "budget-1", nextDate: { lte: d("2026-12-05") } } }),
    );
    expect(transactionCreate.mock.calls.map((call) => call[0].data)).toEqual(
      ["2026-11-21", "2026-11-28", "2026-12-05"].map((date) => ({
        accountId: "checking",
        payeeId: "gym",
        categoryId: "fitness",
        date: d(date),
        amount: -10_000,
        memo: "Gym",
      })),
    );
    // Each step is a compare-and-set from the date it read.
    expect(updateMany.mock.calls.map((call) => call[0])).toEqual([
      { where: { id: "s-1", nextDate: d("2026-11-21") }, data: { nextDate: d("2026-11-28") } },
      { where: { id: "s-1", nextDate: d("2026-11-28") }, data: { nextDate: d("2026-12-05") } },
      { where: { id: "s-1", nextDate: d("2026-12-05") }, data: { nextDate: d("2026-12-12") } },
    ]);
    expect(prisma.account.update).toHaveBeenCalledTimes(3);
    expect(prisma.account.update).toHaveBeenCalledWith({
      where: { id: "checking" },
      data: { balance: { increment: -10_000 } },
    });

    const created = auditEntries().filter((e) => e.entityType === "TRANSACTION");
    expect(created).toHaveLength(3);
    for (const entry of created) {
      expect(entry).toMatchObject({ action: "created", actorId: "creator" });
      expect(entry.changes.scheduledTransactionId).toEqual([null, "s-1"]);
    }
    expect(auditEntries().filter((e) => e.entityType === "SCHEDULED_TRANSACTION")).toHaveLength(3);
  });

  it("commits a long catch-up in batches, each leaving the schedule past what it entered", async () => {
    const total = ENTRY_BATCH_SIZE * 2 + 3;
    const start = d("2026-01-01");
    const today = new Date(start.getTime() + (total - 1) * 86_400_000);
    jest.mocked(prisma.scheduledTransaction.findMany).mockResolvedValue([
      schedule({ frequency: "DAILY", anchorDate: start, nextDate: start }),
    ] as never);

    const entered = await enterDueScheduledTransactions("budget-1", today);

    expect(entered).toBe(total);
    expect(prisma.$transaction).toHaveBeenCalledTimes(3);
    expect(transactionCreate).toHaveBeenCalledTimes(total);
    const lastOfFirstBatch = updateMany.mock.calls[ENTRY_BATCH_SIZE - 1][0];
    const firstOfSecondBatch = updateMany.mock.calls[ENTRY_BATCH_SIZE][0];
    expect(firstOfSecondBatch.where).toEqual({ id: "s-1", nextDate: lastOfFirstBatch.data.nextDate });
  });

  it("keeps the batches already committed when a later one fails", async () => {
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
    const start = d("2026-01-01");
    const today = new Date(start.getTime() + (ENTRY_BATCH_SIZE + 4) * 86_400_000);
    jest.mocked(prisma.scheduledTransaction.findMany).mockResolvedValue([
      schedule({ frequency: "DAILY", anchorDate: start, nextDate: start }),
    ] as never);
    jest
      .mocked(prisma.$transaction)
      .mockImplementationOnce(((fn: (tx: unknown) => unknown) => fn(prisma)) as never)
      .mockRejectedValueOnce(new Error("Transaction timed out"));

    const entered = await enterDueScheduledTransactions("budget-1", today);

    expect(entered).toBe(0);
    expect(transactionCreate).toHaveBeenCalledTimes(ENTRY_BATCH_SIZE);
    expect(consoleError).toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it("enters nothing when another request already advanced the schedule", async () => {
    jest.mocked(prisma.scheduledTransaction.findMany).mockResolvedValue([schedule()] as never);
    updateMany.mockResolvedValue({ count: 0 });

    const entered = await enterDueScheduledTransactions("budget-1", d("2026-12-05"));

    expect(entered).toBe(0);
    expect(updateMany).toHaveBeenCalledTimes(1);
    expect(transactionCreate).not.toHaveBeenCalled();
    expect(prisma.account.update).not.toHaveBeenCalled();
    expect(auditEntries()).toEqual([]);
  });

  it("enters a Transfer schedule as a linked pair, both rows marked", async () => {
    jest.mocked(prisma.scheduledTransaction.findMany).mockResolvedValue([
      schedule({
        payeeId: null,
        categoryId: null,
        nextDate: d("2026-12-05"),
        anchorDate: d("2026-12-05"),
        frequency: "MONTHLY",
        transferAccount: { id: "savings", name: "Savings", onBudget: true, closed: false },
      }),
    ] as never);

    await enterDueScheduledTransactions("budget-1", d("2026-12-05"));

    expect(transactionCreate.mock.calls.map((call) => call[0].data)).toEqual([
      expect.objectContaining({ accountId: "checking", amount: -10_000, categoryId: null, payeeId: null }),
      expect.objectContaining({ accountId: "savings", amount: 10_000, categoryId: null, payeeId: null }),
    ]);
    const rows = auditEntries().filter((e) => e.entityType === "TRANSACTION");
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.actorId).toBe("creator");
      expect(row.changes.scheduledTransactionId).toEqual([null, "s-1"]);
    }
  });

  it("deletes a Once schedule as it's entered", async () => {
    jest.mocked(prisma.scheduledTransaction.findMany).mockResolvedValue([
      schedule({ frequency: "ONCE", nextDate: d("2026-12-01"), anchorDate: d("2026-12-01") }),
    ] as never);

    await enterDueScheduledTransactions("budget-1", d("2026-12-05"));

    expect(deleteMany).toHaveBeenCalledWith({ where: { id: "s-1", nextDate: d("2026-12-01") } });
    expect(updateMany).not.toHaveBeenCalled();
    expect(transactionCreate).toHaveBeenCalledTimes(1);
  });

  it("logs a schedule that fails and still enters the rest", async () => {
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
    jest.mocked(prisma.scheduledTransaction.findMany).mockResolvedValue([
      schedule({ id: "broken", nextDate: d("2026-12-05"), anchorDate: d("2026-12-05") }),
      schedule({ id: "fine", nextDate: d("2026-12-05"), anchorDate: d("2026-12-05") }),
    ] as never);
    transactionCreate.mockRejectedValueOnce(new Error("boom"));

    const entered = await enterDueScheduledTransactions("budget-1", d("2026-12-05"));

    expect(entered).toBe(1);
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining("broken"),
      expect.any(Error),
    );
    consoleError.mockRestore();
  });
});

describe("enterOccurrence (#243)", () => {
  it("records the acting user and the given action for Enter now", async () => {
    const ok = await enterOccurrence(prisma as never, {
      schedule: schedule(),
      date: d("2026-11-10"),
      expected: d("2026-11-21"),
      next: d("2026-11-28"),
      actorId: "user-2",
      action: "entered now",
    });

    expect(ok).toBe(true);
    expect(transactionCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ date: d("2026-11-10") }),
    });
    expect(auditEntries()).toContainEqual(
      expect.objectContaining({
        entityType: "SCHEDULED_TRANSACTION",
        action: "entered now",
        actorId: "user-2",
        changes: { nextDate: [d("2026-11-21").toISOString(), d("2026-11-28").toISOString()] },
      }),
    );
  });
});

describe("deleteSchedulesTouchingAccount (#243)", () => {
  it("deletes the account's schedules and Transfer schedules into it, audited", async () => {
    jest.mocked(prisma.scheduledTransaction.findMany).mockResolvedValue([
      { id: "own", accountId: "checking", transferAccountId: null, amount: -1 },
      { id: "inbound", accountId: "other", transferAccountId: "checking", amount: -2 },
    ] as never);

    await deleteSchedulesTouchingAccount(prisma as never, {
      budgetId: "budget-1",
      actorId: "user-1",
      accountId: "checking",
    });

    expect(prisma.scheduledTransaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { OR: [{ accountId: "checking" }, { transferAccountId: "checking" }] },
      }),
    );
    expect(deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["own", "inbound"] } } });
    expect(auditEntries().map((e) => [e.entityId, e.action, e.actorId])).toEqual([
      ["own", "deleted", "user-1"],
      ["inbound", "deleted", "user-1"],
    ]);
  });

  it("writes nothing when there are none", async () => {
    jest.mocked(prisma.scheduledTransaction.findMany).mockResolvedValue([]);
    await deleteSchedulesTouchingAccount(prisma as never, {
      budgetId: "budget-1",
      actorId: "user-1",
      accountId: "checking",
    });
    expect(deleteMany).not.toHaveBeenCalled();
    expect(auditEntries()).toEqual([]);
  });
});
