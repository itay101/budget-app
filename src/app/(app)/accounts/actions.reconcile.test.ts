import { reconcileAccount } from "@/app/(app)/accounts/actions";
import { prisma } from "@/lib/prisma";
import { requireAccountAccess } from "@/lib/authorization";
import { readyToAssignCategoryId } from "@/lib/systemCategories";
import { RECONCILIATION_ADJUSTMENT_PAYEE } from "@/lib/payees";
import { applyBalanceDelta, findOrCreatePayee } from "./ledger";
import { revalidatePath } from "next/cache";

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
jest.mock("@/lib/paymentCategories", () => ({
  ensurePaymentCategory: jest.fn(),
  startingBalanceCategoryId: jest.fn(),
  syncPaymentCategory: jest.fn(),
}));
jest.mock("./ledger", () => ({
  applyBalanceDelta: jest.fn(),
  applyBalanceDeltas: jest.fn(),
  findOrCreatePayee: jest.fn(() => Promise.resolve("payee-adjustment")),
}));
// The audited* helpers run for real against this client, standing in for
// both `prisma` and the transaction's `tx`.
jest.mock("@/lib/prisma", () => ({
  prisma: {
    account: { findUniqueOrThrow: jest.fn() },
    transaction: { create: jest.fn(), findMany: jest.fn(), updateMany: jest.fn() },
    auditEntry: { create: jest.fn(), createMany: jest.fn() },
    $transaction: jest.fn(),
  },
}));

const transactionCreate = jest.mocked(prisma.transaction.create);
const updateMany = jest.mocked(prisma.transaction.updateMany);

function form(fields: Record<string, string>): FormData {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) formData.set(key, value);
  return formData;
}

function account(balance: number, onBudget = true) {
  jest.mocked(prisma.account.findUniqueOrThrow).mockResolvedValue({ balance, onBudget } as never);
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(prisma.$transaction).mockImplementation(((fn: (tx: unknown) => unknown) => fn(prisma)) as never);
  jest.mocked(requireAccountAccess).mockResolvedValue({ user: { id: "user-1" }, budgetId: "budget-1" } as never);
  jest.mocked(readyToAssignCategoryId).mockResolvedValue("category-rta");
  jest.mocked(prisma.transaction.findMany).mockResolvedValue([
    { id: "transaction-old", cleared: "CLEARED" },
  ] as never);
  transactionCreate.mockImplementation((({ data }: { data: object }) =>
    Promise.resolve({ id: "transaction-adjustment", ...data })) as never);
});

describe("reconcileAccount's balance adjustment (#242)", () => {
  it("adds a reconciled Ready to Assign adjustment for the gap on an on-budget account, then reconciles", async () => {
    account(100_000);

    await reconcileAccount(
      form({ accountId: "account-1", statementAmount: "125500", expectedAdjustment: "25500" }),
    );

    expect(findOrCreatePayee).toHaveBeenCalledWith(prisma, "budget-1", RECONCILIATION_ADJUSTMENT_PAYEE, "user-1");
    expect(readyToAssignCategoryId).toHaveBeenCalledWith(prisma, "budget-1");
    expect(transactionCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        accountId: "account-1",
        payeeId: "payee-adjustment",
        categoryId: "category-rta",
        amount: 25_500,
        cleared: "RECONCILED",
      }),
    });
    expect(prisma.auditEntry.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ entityId: "transaction-adjustment", action: "created" }),
    });
    expect(applyBalanceDelta).toHaveBeenCalledWith(prisma, "account-1", 25_500);
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["transaction-old"] } },
      data: { cleared: "RECONCILED" },
    });
    expect(revalidatePath).toHaveBeenCalledWith("/budget");
  });

  it("leaves an off-budget account's adjustment uncategorized", async () => {
    account(100_000, false);

    await reconcileAccount(
      form({ accountId: "account-1", statementAmount: "90000", expectedAdjustment: "-10000" }),
    );

    expect(readyToAssignCategoryId).not.toHaveBeenCalled();
    expect(transactionCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ categoryId: null, amount: -10_000 }),
    });
  });

  it("signs a statement below the balance as an outflow", async () => {
    account(-20_000);

    await reconcileAccount(
      form({ accountId: "account-1", statementAmount: "-45750", expectedAdjustment: "-25750" }),
    );

    expect(transactionCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ amount: -25_750, categoryId: "category-rta" }),
    });
    expect(applyBalanceDelta).toHaveBeenCalledWith(prisma, "account-1", -25_750);
  });

  it("writes nothing when the balance moved since the user confirmed the gap", async () => {
    account(110_000);

    await expect(
      reconcileAccount(
        form({ accountId: "account-1", statementAmount: "125500", expectedAdjustment: "25500" }),
      ),
    ).rejects.toThrow("This account changed while you were reconciling");

    expect(transactionCreate).not.toHaveBeenCalled();
    expect(applyBalanceDelta).not.toHaveBeenCalled();
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("requires the confirmed gap alongside a statement amount", async () => {
    await expect(
      reconcileAccount(form({ accountId: "account-1", statementAmount: "125500" })),
    ).rejects.toThrow("expectedAdjustment is required");
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("rejects a non-integer milliunits amount", async () => {
    await expect(
      reconcileAccount(
        form({ accountId: "account-1", statementAmount: "125.5", expectedAdjustment: "25500" }),
      ),
    ).rejects.toThrow("statementAmount must be a whole number of milliunits");
  });

  it("skips the adjustment when the statement already matches", async () => {
    account(125_500);

    await reconcileAccount(
      form({ accountId: "account-1", statementAmount: "125500", expectedAdjustment: "0" }),
    );

    expect(transactionCreate).not.toHaveBeenCalled();
    expect(updateMany).toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalledWith("/budget");
  });

  it("keeps the plain reconcile unchanged without a statement amount", async () => {
    await reconcileAccount(form({ accountId: "account-1" }));

    // A split reconciles as its parent; its lines aren't statement rows (#244).
    expect(prisma.transaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ parentTransactionId: null }) }),
    );

    expect(prisma.account.findUniqueOrThrow).not.toHaveBeenCalled();
    expect(transactionCreate).not.toHaveBeenCalled();
    expect(updateMany).toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalledWith("/budget");
  });
});
