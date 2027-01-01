import { suggestCardPayment } from "@/app/(app)/accounts/cardPaymentActions";
import { prisma } from "@/lib/prisma";
import { requireAccountAccess } from "@/lib/authorization";
import { getBudgetMonthRows } from "@/lib/budget";

jest.mock("@/lib/authorization", () => ({ requireAccountAccess: jest.fn() }));
jest.mock("@/lib/budget", () => ({ getBudgetMonthRows: jest.fn() }));
jest.mock("@/lib/prisma", () => ({
  prisma: {
    account: { findFirst: jest.fn(), findMany: jest.fn() },
    category: { findUnique: jest.fn() },
    transaction: { aggregate: jest.fn() },
  },
}));

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(requireAccountAccess).mockResolvedValue({ budgetId: "budget-1" } as never);
  jest.mocked(prisma.account.findFirst).mockResolvedValue({ id: "visa", name: "Visa", onBudget: true, closed: false } as never);
  jest.mocked(prisma.account.findMany).mockResolvedValue([
    { id: "checking", onBudget: true, type: "CHECKING" },
    { id: "visa", onBudget: true, type: "CREDIT_CARD" },
  ] as never);
  jest.mocked(prisma.category.findUnique).mockResolvedValue({ id: "pay-visa" } as never);
  jest.mocked(prisma.transaction.aggregate).mockResolvedValue({ _sum: { amount: -500_000 } } as never);
  jest.mocked(getBudgetMonthRows).mockResolvedValue({
    groups: [{ categories: [{ id: "pay-visa", available: 300_000 }] }],
    hiddenCategories: [],
  } as never);
});

describe("suggestCardPayment (ADR 0047)", () => {
  it("fills a payment from checking with the card's Payment Category Available", async () => {
    await expect(suggestCardPayment(form({ accountId: "checking", otherAccountName: "Visa" }))).resolves.toEqual({
      amount: 300_000,
      direction: "outflow",
    });
    expect(prisma.transaction.aggregate).toHaveBeenCalledWith({
      where: { accountId: "visa", parentTransactionId: null, cleared: { in: ["CLEARED", "RECONCILED"] } },
      _sum: { amount: true },
    });
  });

  it("caps it at the cleared balance the card owes", async () => {
    jest.mocked(prisma.transaction.aggregate).mockResolvedValue({ _sum: { amount: -120_000 } } as never);
    await expect(suggestCardPayment(form({ accountId: "checking", otherAccountName: "Visa" }))).resolves.toEqual({
      amount: 120_000,
      direction: "outflow",
    });
  });

  it("suggests nothing when the transfer isn't a card payment, or there's nothing to pay", async () => {
    await expect(suggestCardPayment(form({ accountId: "checking" }))).resolves.toBeNull();
    jest.mocked(prisma.account.findFirst).mockResolvedValueOnce(null);
    await expect(suggestCardPayment(form({ accountId: "checking", otherAccountName: "Gone" }))).resolves.toBeNull();
    jest.mocked(prisma.account.findMany).mockResolvedValueOnce([
      { id: "checking", onBudget: true, type: "CHECKING" },
      { id: "visa", onBudget: true, type: "SAVINGS" },
    ] as never);
    await expect(suggestCardPayment(form({ accountId: "checking", otherAccountName: "Visa" }))).resolves.toBeNull();
    jest.mocked(prisma.transaction.aggregate).mockResolvedValueOnce({ _sum: { amount: null } } as never);
    await expect(suggestCardPayment(form({ accountId: "checking", otherAccountName: "Visa" }))).resolves.toBeNull();
  });
});
