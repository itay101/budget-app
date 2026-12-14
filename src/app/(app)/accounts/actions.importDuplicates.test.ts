import { checkImportDuplicates } from "./actions";
import { prisma } from "@/lib/prisma";
import { requireAccountAccess } from "@/lib/authorization";

jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("@/lib/auth", () => ({ getCurrentUser: jest.fn() }));
jest.mock("@/lib/budget", () => ({ getCurrentBudget: jest.fn() }));
jest.mock("@/lib/authorization", () => ({
  accessibleBudgetWhere: jest.fn(() => ({})),
  requireAccountAccess: jest.fn(),
  requireBudgetAccess: jest.fn(),
  requireTransactionAccess: jest.fn(),
}));
jest.mock("./ledger", () => ({
  applyBalanceDelta: jest.fn(),
  applyBalanceDeltas: jest.fn(),
  findOrCreatePayee: jest.fn(),
}));
jest.mock("@/lib/prisma", () => ({
  prisma: { transaction: { findMany: jest.fn() }, $transaction: jest.fn() },
}));

function form(rows: object[]): FormData {
  const formData = new FormData();
  formData.set("accountId", "checking");
  formData.set("rows", JSON.stringify(rows));
  return formData;
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(requireAccountAccess).mockResolvedValue({ user: { id: "u1" } } as never);
});

describe("checkImportDuplicates after an Import Match (#272 / ADR 0019)", () => {
  it("also finds rows by their stored imported date", async () => {
    jest.mocked(prisma.transaction.findMany).mockResolvedValue([]);
    await checkImportDuplicates(form([{ date: "2026-12-10", payeeName: "X", memo: "", amount: -4.5 }]));

    const range = { gte: new Date("2026-12-10"), lte: new Date("2026-12-10") };
    expect(prisma.transaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ OR: [{ date: range }, { importedDate: range }] }),
      }),
    );
  });

  it("flags a re-imported row that was matched to an entered transaction", async () => {
    jest.mocked(prisma.transaction.findMany).mockResolvedValue([
      {
        // The entered row kept its own date and payee; the file's are stored.
        date: new Date("2026-12-08T00:00:00Z"),
        amount: -4_500,
        payee: { name: "Coffee" },
        importedDate: new Date("2026-12-10T00:00:00Z"),
        importedPayeeName: "COFFEE SHOP 12",
        importedAmount: -4_500,
      },
    ] as never);

    const result = await checkImportDuplicates(
      form([
        { date: "2026-12-10", payeeName: "Coffee Shop 12", memo: "", amount: -4.5 },
        { date: "2026-12-08", payeeName: "coffee", memo: "", amount: -4.5 },
        { date: "2026-12-10", payeeName: "COFFEE SHOP 12", memo: "", amount: -5 },
      ]),
    );

    expect(result).toEqual([true, true, false]);
  });

  it("still flags the re-import after the matched row's amount was edited", async () => {
    jest.mocked(prisma.transaction.findMany).mockResolvedValue([
      {
        date: new Date("2026-12-08T00:00:00Z"),
        amount: -6_000,
        payee: { name: "Coffee" },
        importedDate: new Date("2026-12-10T00:00:00Z"),
        importedPayeeName: "COFFEE SHOP 12",
        importedAmount: -4_500,
      },
    ] as never);

    const result = await checkImportDuplicates(
      form([{ date: "2026-12-10", payeeName: "COFFEE SHOP 12", memo: "", amount: -4.5 }]),
    );

    expect(result).toEqual([true]);
  });
});
