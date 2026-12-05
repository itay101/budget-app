import {
  createScheduledTransaction,
  deleteScheduledTransaction,
  enterScheduledTransactionNow,
  skipScheduledTransaction,
  updateScheduledTransaction,
} from "@/app/(app)/accounts/scheduleActions";
import { prisma } from "@/lib/prisma";
import { requireAccountAccess, requireScheduledTransactionAccess } from "@/lib/authorization";
import { revalidatePath } from "next/cache";

jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("@/lib/authorization", () => ({
  requireAccountAccess: jest.fn(),
  requireScheduledTransactionAccess: jest.fn(),
}));
// The audit, ledger and transfer helpers run for real against this
// client, standing in for both `prisma` and the transaction's `tx`.
jest.mock("@/lib/prisma", () => ({
  prisma: {
    account: { findUniqueOrThrow: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
    category: { findUnique: jest.fn() },
    payee: { findFirst: jest.fn(), create: jest.fn() },
    scheduledTransaction: {
      create: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      deleteMany: jest.fn(),
      delete: jest.fn(),
    },
    transaction: { create: jest.fn(), update: jest.fn() },
    auditEntry: { create: jest.fn(), createMany: jest.fn() },
    $transaction: jest.fn(),
  },
}));

const d = (iso: string) => new Date(`${iso}T00:00:00Z`);
const TODAY = d("2026-12-05");

function form(fields: Record<string, string>): FormData {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) formData.set(key, value);
  return formData;
}

const base = {
  accountId: "checking",
  date: "2026-12-10",
  frequency: "MONTHLY",
  payeeName: "Gym",
  categoryId: "fitness",
  memo: "Membership",
  amount: "-30",
};

const auditCreate = jest.mocked(prisma.auditEntry.create);
const scheduleCreate = jest.mocked(prisma.scheduledTransaction.create);
const accountFind = jest.mocked(prisma.account.findUniqueOrThrow);

function auditEntries() {
  return auditCreate.mock.calls.map((call) => call[0].data) as unknown as {
    entityType: string;
    entityId: string;
    action: string;
    actorId: string;
    changes: Record<string, [unknown, unknown]>;
  }[];
}

/** A stored schedule as the actions read it. */
function stored(overrides: Record<string, unknown> = {}) {
  return {
    id: "s-1",
    budgetId: "budget-1",
    accountId: "checking",
    transferAccountId: null,
    payeeId: "gym",
    categoryId: "fitness",
    amount: -30_000,
    memo: "Membership",
    frequency: "MONTHLY",
    anchorDate: d("2026-01-31"),
    nextDate: d("2026-12-31"),
    createdById: "creator",
    account: { onBudget: true },
    transferAccount: null,
    ...overrides,
  };
}

beforeAll(() => {
  jest.useFakeTimers({ now: new Date("2026-12-05T15:00:00Z") });
});
afterAll(() => {
  jest.useRealTimers();
});

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(prisma.$transaction).mockImplementation(((fn: (tx: unknown) => unknown) => fn(prisma)) as never);
  jest.mocked(requireAccountAccess).mockResolvedValue({ user: { id: "user-1" }, budgetId: "budget-1" } as never);
  jest.mocked(requireScheduledTransactionAccess).mockResolvedValue({ user: { id: "user-1" }, budgetId: "budget-1" } as never);
  accountFind.mockResolvedValue({ onBudget: true, closed: false } as never);
  jest.mocked(prisma.category.findUnique).mockResolvedValue({
    systemKind: null,
    paymentForAccountId: null,
    categoryGroup: { budgetId: "budget-1" },
  } as never);
  jest.mocked(prisma.payee.findFirst).mockResolvedValue({ id: "gym" } as never);
  scheduleCreate.mockResolvedValue({ id: "s-new" } as never);
  jest.mocked(prisma.scheduledTransaction.updateMany).mockResolvedValue({ count: 1 });
  jest.mocked(prisma.scheduledTransaction.deleteMany).mockResolvedValue({ count: 1 });
  jest.mocked(prisma.transaction.create).mockImplementation((async (args: { data: object }) => ({
    id: "t-1",
    ...args.data,
  })) as never);
});

describe("createScheduledTransaction (#243)", () => {
  it("saves the schedule anchored on its first date, audited under the creator, and moves no money", async () => {
    await createScheduledTransaction(form(base));

    expect(scheduleCreate).toHaveBeenCalledWith({
      data: {
        budgetId: "budget-1",
        createdById: "user-1",
        accountId: "checking",
        payeeId: "gym",
        transferAccountId: null,
        categoryId: "fitness",
        amount: -30_000,
        memo: "Membership",
        frequency: "MONTHLY",
        anchorDate: d("2026-12-10"),
        nextDate: d("2026-12-10"),
      },
    });
    expect(prisma.transaction.create).not.toHaveBeenCalled();
    expect(prisma.account.update).not.toHaveBeenCalled();
    expect(auditEntries()).toEqual([
      expect.objectContaining({ entityType: "SCHEDULED_TRANSACTION", entityId: "s-new", action: "created", actorId: "user-1" }),
    ]);
    expect(revalidatePath).toHaveBeenCalledWith("/accounts/checking");
    expect(revalidatePath).not.toHaveBeenCalledWith("/budget");
  });

  it("accepts today", async () => {
    await createScheduledTransaction(form({ ...base, date: "2026-12-05" }));
    expect(scheduleCreate).toHaveBeenCalled();
  });

  it.each([
    [{ date: "2026-12-04" }, /past/],
    [{ date: "2032-01-01" }, /5 years/],
    [{ date: "" }, /Date is required/],
    [{ frequency: "FORTNIGHTLY" }, /how often/],
  ])("refuses %j", async (fields, message) => {
    await expect(createScheduledTransaction(form({ ...base, ...fields }))).rejects.toThrow(message);
    expect(scheduleCreate).not.toHaveBeenCalled();
  });

  it("refuses a closed account", async () => {
    accountFind.mockResolvedValue({ onBudget: true, closed: true } as never);
    await expect(createScheduledTransaction(form(base))).rejects.toThrow(/closed account/);
  });

  describe("Transfer schedules (ADR 0007)", () => {
    function target(onBudget: boolean) {
      jest.mocked(prisma.account.findFirst).mockResolvedValue({
        id: "savings",
        name: "Savings",
        onBudget,
        closed: false,
      } as never);
    }

    it("stores the target account and no payee", async () => {
      target(true);
      await createScheduledTransaction(form({ ...base, payeeName: "Transfer: Savings", categoryId: "" }));
      expect(scheduleCreate).toHaveBeenCalledWith({
        data: expect.objectContaining({ transferAccountId: "savings", payeeId: null, categoryId: null }),
      });
      expect(revalidatePath).toHaveBeenCalledWith("/accounts/savings");
    });

    it("refuses a category on an on ↔ on Transfer", async () => {
      target(true);
      await expect(
        createScheduledTransaction(form({ ...base, payeeName: "Transfer: Savings" })),
      ).rejects.toThrow("This transfer can't have a category");
    });

    it("requires a category on an on ↔ off Transfer", async () => {
      target(false);
      await expect(
        createScheduledTransaction(form({ ...base, payeeName: "Transfer: Savings", categoryId: "" })),
      ).rejects.toThrow("Categorize the on-budget side of this transfer");
    });

    it("refuses an unknown target", async () => {
      jest.mocked(prisma.account.findFirst).mockResolvedValue(null);
      await expect(
        createScheduledTransaction(form({ ...base, payeeName: "Transfer: Nowhere" })),
      ).rejects.toThrow("Transfer account not found");
    });
  });
});

describe("updateScheduledTransaction (#243)", () => {
  const editForm = (fields: Record<string, string> = {}) =>
    form({ ...base, scheduleId: "s-1", date: "2026-12-31", ...fields });

  it("keeps the anchor when only other fields change, and audits just those", async () => {
    jest.mocked(prisma.scheduledTransaction.findUniqueOrThrow).mockResolvedValue(stored() as never);

    await updateScheduledTransaction(editForm({ amount: "-35" }));

    const data = jest.mocked(prisma.scheduledTransaction.update).mock.calls[0][0].data;
    expect(data).not.toHaveProperty("anchorDate");
    expect(data).toMatchObject({ amount: -35_000 });
    expect(auditEntries()).toEqual([
      expect.objectContaining({ action: "updated", changes: { amount: [-30_000, -35_000] } }),
    ]);
  });

  it("re-anchors on a new date", async () => {
    jest.mocked(prisma.scheduledTransaction.findUniqueOrThrow).mockResolvedValue(stored() as never);

    await updateScheduledTransaction(editForm({ date: "2026-12-20" }));

    expect(prisma.scheduledTransaction.update).toHaveBeenCalledWith({
      where: { id: "s-1" },
      data: expect.objectContaining({ anchorDate: d("2026-12-20"), nextDate: d("2026-12-20") }),
    });
  });

  it("refuses moving the date into the past", async () => {
    jest.mocked(prisma.scheduledTransaction.findUniqueOrThrow).mockResolvedValue(stored() as never);
    await expect(updateScheduledTransaction(editForm({ date: "2026-12-01" }))).rejects.toThrow(/past/);
    expect(prisma.scheduledTransaction.update).not.toHaveBeenCalled();
  });
});

describe("skipScheduledTransaction (#243)", () => {
  it("advances to the next occurrence without entering one", async () => {
    jest.mocked(prisma.scheduledTransaction.findUniqueOrThrow).mockResolvedValue(stored() as never);

    await skipScheduledTransaction(form({ scheduleId: "s-1" }));

    expect(prisma.scheduledTransaction.updateMany).toHaveBeenCalledWith({
      where: { id: "s-1", nextDate: d("2026-12-31") },
      data: { nextDate: d("2027-01-31") },
    });
    expect(prisma.transaction.create).not.toHaveBeenCalled();
    expect(auditEntries()).toEqual([expect.objectContaining({ action: "skipped", actorId: "user-1" })]);
  });

  it("deletes a Once schedule", async () => {
    jest.mocked(prisma.scheduledTransaction.findUniqueOrThrow).mockResolvedValue(
      stored({ frequency: "ONCE" }) as never,
    );
    await skipScheduledTransaction(form({ scheduleId: "s-1" }));
    expect(prisma.scheduledTransaction.deleteMany).toHaveBeenCalledWith({
      where: { id: "s-1", nextDate: d("2026-12-31") },
    });
  });

  it("refuses when the schedule moved on meanwhile", async () => {
    jest.mocked(prisma.scheduledTransaction.findUniqueOrThrow).mockResolvedValue(stored() as never);
    jest.mocked(prisma.scheduledTransaction.updateMany).mockResolvedValue({ count: 0 });
    await expect(skipScheduledTransaction(form({ scheduleId: "s-1" }))).rejects.toThrow(/just changed/);
    expect(auditCreate).not.toHaveBeenCalled();
  });
});

describe("enterScheduledTransactionNow (#243)", () => {
  it("enters the next occurrence dated today, advances, and revalidates the budget", async () => {
    jest.mocked(prisma.scheduledTransaction.findUniqueOrThrow).mockResolvedValue(stored() as never);

    await enterScheduledTransactionNow(form({ scheduleId: "s-1" }));

    expect(prisma.transaction.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ accountId: "checking", date: TODAY, amount: -30_000 }),
    });
    expect(prisma.scheduledTransaction.updateMany).toHaveBeenCalledWith({
      where: { id: "s-1", nextDate: d("2026-12-31") },
      data: { nextDate: d("2027-01-31") },
    });
    expect(auditEntries()).toContainEqual(
      expect.objectContaining({ entityType: "SCHEDULED_TRANSACTION", action: "entered now", actorId: "user-1" }),
    );
    expect(revalidatePath).toHaveBeenCalledWith("/budget");
  });
});

describe("deleteScheduledTransaction (#243)", () => {
  it("deletes it with an audited snapshot", async () => {
    jest.mocked(prisma.scheduledTransaction.findUniqueOrThrow).mockResolvedValue(stored() as never);

    await deleteScheduledTransaction(form({ scheduleId: "s-1" }));

    expect(prisma.scheduledTransaction.delete).toHaveBeenCalledWith({ where: { id: "s-1" } });
    expect(auditEntries()).toEqual([
      expect.objectContaining({
        entityType: "SCHEDULED_TRANSACTION",
        action: "deleted",
        changes: expect.objectContaining({ amount: [-30_000, null] }),
      }),
    ]);
  });
});
