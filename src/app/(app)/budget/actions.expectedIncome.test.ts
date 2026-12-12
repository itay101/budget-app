import { setExpectedIncome } from "@/app/(app)/budget/actions";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { getCurrentBudget, requireNavigableMonth } from "@/lib/budget";

jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("@/lib/auth", () => ({ getCurrentUser: jest.fn() }));
jest.mock("@/lib/authorization", () => ({
  requireCategoryAccess: jest.fn(),
  requireCategoryGroupAccess: jest.fn(),
}));
jest.mock("@/lib/budget", () => ({
  getCurrentBudget: jest.fn(),
  requireNavigableMonth: jest.fn(),
}));
// The audited* helpers run for real against this client, standing in for
// both `prisma` and the transaction's `tx`.
jest.mock("@/lib/prisma", () => ({
  prisma: {
    expectedIncome: { findMany: jest.fn(), create: jest.fn(), update: jest.fn() },
    auditEntry: { create: jest.fn() },
    $transaction: jest.fn(),
  },
}));

const rows = jest.mocked(prisma.expectedIncome);
const auditCreate = jest.mocked(prisma.auditEntry.create);

const utc = (y: number, m: number) => new Date(Date.UTC(y, m - 1, 1));
const october = utc(2026, 10);
const march = utc(2026, 3);

function form(amount: string): FormData {
  const formData = new FormData();
  formData.set("month", "2026-10");
  formData.set("amount", amount);
  return formData;
}

function auditedChanges() {
  return auditCreate.mock.calls.map(([args]) => args.data);
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getCurrentBudget).mockResolvedValue({ id: "budget-1" } as never);
  jest.mocked(getCurrentUser).mockResolvedValue({ id: "user-1" } as never);
  jest.mocked(requireNavigableMonth).mockResolvedValue(october);
  jest.mocked(prisma.$transaction).mockImplementation(((fn: (tx: unknown) => unknown) => fn(prisma)) as never);
  rows.findMany.mockResolvedValue([]);
  rows.create.mockImplementation((({ data }: { data: object }) => Promise.resolve({ id: "income-new", ...data })) as never);
  rows.update.mockResolvedValue({} as never);
});

describe("setExpectedIncome (#184, ADR 0016)", () => {
  it("checks the month against the current budget and reads only the row in effect", async () => {
    await setExpectedIncome(form("4500"));

    expect(requireNavigableMonth).toHaveBeenCalledWith("budget-1", "2026-10");
    expect(rows.findMany).toHaveBeenCalledWith({
      where: { budgetId: "budget-1", startMonth: { lte: october } },
      orderBy: { startMonth: "desc" },
      take: 1,
      select: { id: true, startMonth: true, amount: true },
    });
  });

  it("creates a row at the viewed month when an earlier one is in effect, leaving that one alone", async () => {
    rows.findMany.mockResolvedValue([{ id: "income-march", startMonth: march, amount: 4_000_000 }] as never);

    await setExpectedIncome(form("4500"));

    expect(rows.update).not.toHaveBeenCalled();
    expect(rows.create).toHaveBeenCalledWith({
      data: { budgetId: "budget-1", startMonth: october, amount: 4_500_000 },
    });
    expect(auditedChanges()).toEqual([
      expect.objectContaining({
        budgetId: "budget-1",
        entityType: "EXPECTED_INCOME",
        entityId: "income-new",
        action: "created",
        actorId: "user-1",
      }),
    ]);
  });

  it("updates the viewed month's own row and audits the amount's change", async () => {
    rows.findMany.mockResolvedValue([{ id: "income-october", startMonth: october, amount: 4_000_000 }] as never);

    await setExpectedIncome(form("4500"));

    expect(rows.create).not.toHaveBeenCalled();
    expect(rows.update).toHaveBeenCalledWith({ where: { id: "income-october" }, data: { amount: 4_500_000 } });
    expect(auditedChanges()).toEqual([
      expect.objectContaining({
        entityType: "EXPECTED_INCOME",
        entityId: "income-october",
        action: "updated",
        changes: { amount: [4_000_000, 4_500_000] },
      }),
    ]);
  });

  it("clears it from the viewed month on with a null row", async () => {
    rows.findMany.mockResolvedValue([{ id: "income-march", startMonth: march, amount: 4_000_000 }] as never);

    await setExpectedIncome(form(""));

    expect(rows.create).toHaveBeenCalledWith({ data: { budgetId: "budget-1", startMonth: october, amount: null } });
  });

  it("writes nothing when the figure is already in effect", async () => {
    rows.findMany.mockResolvedValue([{ id: "income-march", startMonth: march, amount: 4_500_000 }] as never);

    await setExpectedIncome(form("4500"));

    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(auditCreate).not.toHaveBeenCalled();
  });

  it("writes nothing when clearing a figure that isn't set", async () => {
    await setExpectedIncome(form(""));

    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("rejects a negative amount before writing", async () => {
    await expect(setExpectedIncome(form("-1"))).rejects.toThrow("Expected Income must be an amount of 0 or more");
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
