import { recordLoanPayment } from "./loanActions";
import { prisma } from "@/lib/prisma";
import { requireAccountAccess } from "@/lib/authorization";
import { createTransferPair } from "./transfers";

jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("@/lib/authorization", () => ({ requireAccountAccess: jest.fn() }));
jest.mock("./transfers", () => ({ createTransferPair: jest.fn() }));
jest.mock("@/lib/prisma", () => ({
  prisma: {
    account: { findUniqueOrThrow: jest.fn(), findFirst: jest.fn() },
    $transaction: jest.fn(),
  },
}));

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};

const loan = {
  id: "home",
  name: "Home",
  type: "MORTGAGE",
  onBudget: false,
  closed: false,
  loanCategory: { id: "cat-home" },
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(prisma.$transaction).mockImplementation(((fn: (tx: unknown) => unknown) => fn(prisma)) as never);
  jest.mocked(requireAccountAccess).mockResolvedValue({ user: { id: "user-1" }, budgetId: "budget-1" } as never);
  jest.mocked(prisma.account.findUniqueOrThrow).mockResolvedValue(loan as never);
  jest.mocked(prisma.account.findFirst).mockResolvedValue({ id: "checking", onBudget: true } as never);
});

describe("recordLoanPayment (ADR 0051)", () => {
  it("transfers the payment from checking to the loan, out of the loan's paired category", async () => {
    await recordLoanPayment(
      form({ loanAccountId: "home", fromAccountId: "checking", amount: "1500", date: "2027-01-15" }),
    );

    expect(prisma.account.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "checking", budgetId: "budget-1", closed: false } }),
    );
    expect(createTransferPair).toHaveBeenCalledWith(prisma, {
      budgetId: "budget-1",
      actorId: "user-1",
      fromAccountId: "checking",
      fromOnBudget: true,
      other: { id: "home", name: "Home", onBudget: false, closed: false },
      date: new Date("2027-01-15"),
      amount: -1_500_000,
      memo: null,
      categoryId: "cat-home",
      linkTransactionId: null,
    });
  });

  it("refuses a zero amount, and an account that isn't a loan", async () => {
    await expect(
      recordLoanPayment(form({ loanAccountId: "home", fromAccountId: "checking", amount: "0" })),
    ).rejects.toThrow(/greater than zero/);

    jest.mocked(prisma.account.findUniqueOrThrow).mockResolvedValue({ ...loan, type: "SAVINGS" } as never);
    await expect(
      recordLoanPayment(form({ loanAccountId: "home", fromAccountId: "checking", amount: "10" })),
    ).rejects.toThrow(/isn't a loan/);
    expect(createTransferPair).not.toHaveBeenCalled();
  });
});
