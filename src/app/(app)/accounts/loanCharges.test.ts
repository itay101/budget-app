import { prisma } from "@/lib/prisma";
import { enterDueLoanCharges } from "./loanCharges";

jest.mock("./ledger", () => ({
  applyBalanceDelta: jest.fn(),
  findOrCreatePayee: jest.fn((_tx: unknown, _budgetId: string, name: string) => Promise.resolve(`payee-${name}`)),
}));
// The audited* helpers run for real against this client, standing in for
// both `prisma` and the transaction's `tx`.
jest.mock("@/lib/prisma", () => ({
  prisma: {
    account: { findMany: jest.fn(), updateMany: jest.fn() },
    transaction: { aggregate: jest.fn(), create: jest.fn() },
    auditEntry: { create: jest.fn(), createMany: jest.fn() },
    $transaction: jest.fn(),
  },
}));

const mortgage = {
  id: "home",
  budgetId: "budget-1",
  createdAt: new Date("2026-12-10"),
  interestRate: 4250,
  escrow: 300_000,
  interestChargedThrough: new Date("2026-12-01"),
  budget: { ownerId: "owner-1" },
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(prisma.$transaction).mockImplementation(((fn: (tx: unknown) => unknown) => fn(prisma)) as never);
  jest.mocked(prisma.account.findMany).mockResolvedValue([mortgage] as never);
  jest.mocked(prisma.account.updateMany).mockResolvedValue({ count: 1 } as never);
  jest.mocked(prisma.transaction.aggregate).mockResolvedValue({ _sum: { amount: -250_000_000 } } as never);
  jest.mocked(prisma.transaction.create).mockImplementation((({ data }: { data: object }) =>
    Promise.resolve({ id: "t", ...data })) as never);
});

describe("enterDueLoanCharges (ADR 0051)", () => {
  it("adds each due month's interest and escrow to an open loan, dated the 1st, off budget", async () => {
    await expect(enterDueLoanCharges("budget-1", new Date("2027-02-03"))).resolves.toBe(2);

    expect(prisma.account.updateMany).toHaveBeenNthCalledWith(1, {
      where: { id: "home", interestChargedThrough: new Date("2026-12-01") },
      data: { interestChargedThrough: new Date("2027-01-01") },
    });
    expect(prisma.account.updateMany).toHaveBeenNthCalledWith(2, {
      where: { id: "home", interestChargedThrough: new Date("2027-01-01") },
      data: { interestChargedThrough: new Date("2027-02-01") },
    });
    expect(prisma.transaction.aggregate).toHaveBeenCalledWith({
      where: { accountId: "home", parentTransactionId: null, date: { lt: new Date("2027-01-01") } },
      _sum: { amount: true },
    });
    expect(prisma.transaction.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        accountId: "home",
        payeeId: "payee-Interest Charge",
        categoryId: null,
        date: new Date("2027-01-01"),
        amount: -885_420,
      }),
    });
    expect(prisma.transaction.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ payeeId: "payee-Escrow and Fees", amount: -300_000 }),
    });
    expect(prisma.transaction.create).toHaveBeenCalledTimes(4);
  });

  it("charges from the month after a loan opened when it has never been charged", async () => {
    jest.mocked(prisma.account.findMany).mockResolvedValue([{ ...mortgage, interestChargedThrough: null }] as never);

    await enterDueLoanCharges("budget-1", new Date("2027-01-05"));

    expect(prisma.account.updateMany).toHaveBeenCalledTimes(1);
    expect(prisma.account.updateMany).toHaveBeenCalledWith({
      where: { id: "home", interestChargedThrough: null },
      data: { interestChargedThrough: new Date("2027-01-01") },
    });
  });

  it("writes nothing when another request already charged the month", async () => {
    jest.mocked(prisma.account.updateMany).mockResolvedValue({ count: 0 } as never);

    await expect(enterDueLoanCharges("budget-1", new Date("2027-02-03"))).resolves.toBe(0);
    expect(prisma.transaction.create).not.toHaveBeenCalled();
    expect(prisma.account.updateMany).toHaveBeenCalledTimes(1);
  });

  it("adds no interest row when nothing is owed, and looks only at open loans", async () => {
    jest.mocked(prisma.transaction.aggregate).mockResolvedValue({ _sum: { amount: 0 } } as never);
    jest.mocked(prisma.account.findMany).mockResolvedValue([{ ...mortgage, escrow: 0 }] as never);

    await enterDueLoanCharges("budget-1", new Date("2027-01-05"));

    expect(prisma.transaction.create).not.toHaveBeenCalled();
    expect(prisma.account.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ budgetId: "budget-1", closed: false }) }),
    );
  });
});
