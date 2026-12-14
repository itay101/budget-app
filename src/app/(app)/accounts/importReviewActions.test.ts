import { approveTransactions, unmatchTransaction } from "./importReviewActions";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { requireTransactionAccess } from "@/lib/authorization";
import { recordAuditEntries } from "@/lib/audit";
import { applyBalanceDelta, findOrCreatePayee } from "./ledger";

jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("@/lib/auth", () => ({ getCurrentUser: jest.fn() }));
jest.mock("@/lib/authorization", () => ({
  accessibleBudgetWhere: jest.fn(() => ({ ownerId: "u1" })),
  requireTransactionAccess: jest.fn(),
}));
jest.mock("@/lib/audit", () => ({
  ...jest.requireActual("@/lib/audit"),
  recordAuditEntries: jest.fn(),
}));
jest.mock("./ledger", () => ({
  applyBalanceDelta: jest.fn(),
  findOrCreatePayee: jest.fn(() => Promise.resolve("payee-imported")),
}));
jest.mock("@/lib/prisma", () => ({
  prisma: {
    transaction: {
      findMany: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      create: jest.fn(({ data }) => Promise.resolve({ id: "recreated", ...data })),
    },
    $transaction: jest.fn(),
  },
}));

function form(fields: Record<string, string>): FormData {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) formData.set(key, value);
  return formData;
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(prisma.$transaction).mockImplementation(((fn: (tx: unknown) => unknown) => fn(prisma)) as never);
  jest.mocked(getCurrentUser).mockResolvedValue({ id: "u1" } as never);
  jest.mocked(requireTransactionAccess).mockResolvedValue({ user: { id: "u1" }, budgetId: "b1" } as never);
});

describe("approveTransactions (#272)", () => {
  it("approves only the Unapproved rows the user can reach, one audit entry each", async () => {
    jest.mocked(prisma.transaction.findMany).mockResolvedValue([
      { id: "t1", accountId: "checking", account: { budgetId: "b1" } },
    ] as never);

    await approveTransactions(form({ transactionIds: JSON.stringify(["t1", "t2"]) }));

    expect(prisma.transaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: { in: ["t1", "t2"] }, approved: false }),
      }),
    );
    expect(prisma.transaction.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["t1"] } },
      data: { approved: true },
    });
    expect(recordAuditEntries).toHaveBeenCalledWith(prisma, [
      expect.objectContaining({ entityId: "t1", action: "updated" }),
    ]);
  });

  it("does nothing when nothing is waiting", async () => {
    jest.mocked(prisma.transaction.findMany).mockResolvedValue([]);
    await approveTransactions(form({ transactionIds: JSON.stringify(["t1"]) }));
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe("unmatchTransaction (#272 / ADR 0019)", () => {
  const match = {
    accountId: "checking",
    amount: -4_500,
    cleared: "CLEARED",
    approved: false,
    matchedAt: new Date("2026-12-14T08:00:00Z"),
    importedDate: new Date("2026-12-10T00:00:00Z"),
    importedPayeeName: "COFFEE SHOP 12",
    importedMemo: "card 1234",
  };

  it("restores the entered row and recreates the imported one, moving the balance once", async () => {
    jest.mocked(prisma.transaction.findUniqueOrThrow).mockResolvedValue(match as never);

    await unmatchTransaction(form({ transactionId: "entered" }));

    expect(prisma.transaction.update).toHaveBeenCalledWith({
      where: { id: "entered" },
      data: {
        cleared: "UNCLEARED",
        approved: true,
        importedDate: null,
        importedPayeeName: null,
        importedMemo: null,
        matchedAt: null,
      },
    });
    expect(findOrCreatePayee).toHaveBeenCalledWith(prisma, "b1", "COFFEE SHOP 12", "u1");
    expect(prisma.transaction.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        accountId: "checking",
        payeeId: "payee-imported",
        date: match.importedDate,
        amount: -4_500,
        memo: "card 1234",
        cleared: "CLEARED",
        approved: false,
        importedDate: match.importedDate,
      }),
    });
    expect(applyBalanceDelta).toHaveBeenCalledWith(prisma, "checking", -4_500);
  });

  it("refuses a reconciled match", async () => {
    jest.mocked(prisma.transaction.findUniqueOrThrow).mockResolvedValue({ ...match, cleared: "RECONCILED" } as never);
    await expect(unmatchTransaction(form({ transactionId: "entered" }))).rejects.toThrow(
      "Un-reconcile this transaction before you unmatch it",
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("refuses a row that isn't a match", async () => {
    jest.mocked(prisma.transaction.findUniqueOrThrow).mockResolvedValue({ ...match, matchedAt: null } as never);
    await expect(unmatchTransaction(form({ transactionId: "entered" }))).rejects.toThrow("not an Import Match");
  });
});
