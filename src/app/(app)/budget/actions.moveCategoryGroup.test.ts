import { moveCategoryGroup } from "@/app/(app)/budget/actions";
import { prisma } from "@/lib/prisma";
import { requireCategoryGroupAccess } from "@/lib/authorization";
import { revalidatePath } from "next/cache";

jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("@/lib/auth", () => ({ getCurrentUser: jest.fn() }));
jest.mock("@/lib/authorization", () => ({
  requireCategoryAccess: jest.fn(),
  requireCategoryGroupAccess: jest.fn(),
}));
jest.mock("@/lib/budget", () => ({
  getBudgetMonthRows: jest.fn(),
  getCurrentBudget: jest.fn(),
  requireNavigableMonth: jest.fn(),
}));
// The audit helpers run for real against this client, standing in for
// both `prisma` and the transaction's `tx`.
jest.mock("@/lib/prisma", () => ({
  prisma: {
    categoryGroup: { findMany: jest.fn(), update: jest.fn() },
    auditEntry: { create: jest.fn(), createMany: jest.fn() },
    $transaction: jest.fn(),
  },
}));

const groups = [
  { id: "bills", sortOrder: 0 },
  { id: "cards", sortOrder: 1 }, // Credit Card Payments
  { id: "fun", sortOrder: 2 },
  { id: "savings", sortOrder: 3 },
];

function form(fields: Record<string, string>) {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) formData.set(key, value);
  return formData;
}

/** Each group's new sortOrder, by id. */
function renumbered() {
  return Object.fromEntries(
    jest.mocked(prisma.categoryGroup.update).mock.calls.map(([args]) => [
      args.where.id,
      (args.data as { sortOrder: number }).sortOrder,
    ]),
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(requireCategoryGroupAccess).mockImplementation((async (id: string) => ({
    user: { id: "user-1" },
    budgetId: "budget-1",
    systemKind: id === "cards" ? "CREDIT_CARD_PAYMENTS" : id === "inflow" ? "INFLOW" : null,
  })) as never);
  jest.mocked(prisma.categoryGroup.findMany).mockResolvedValue(groups as never);
  jest.mocked(prisma.$transaction).mockImplementation(((fn: (tx: unknown) => unknown) => fn(prisma)) as never);
});

describe("moveCategoryGroup", () => {
  it("puts a group before another and renumbers the shown groups", async () => {
    await moveCategoryGroup(form({ categoryGroupId: "savings", beforeCategoryGroupId: "cards" }));

    expect(renumbered()).toEqual({ bills: 0, savings: 1, cards: 2, fun: 3 });
    expect(jest.mocked(prisma.categoryGroup.findMany).mock.calls[0][0]).toMatchObject({
      where: { budgetId: "budget-1", OR: [{ systemKind: null }, { systemKind: "CREDIT_CARD_PAYMENTS" }] },
    });
    expect(revalidatePath).toHaveBeenCalledWith("/budget");
  });

  it("puts a group last when there's no group to go before", async () => {
    await moveCategoryGroup(form({ categoryGroupId: "bills" }));

    expect(renumbered()).toEqual({ cards: 0, fun: 1, savings: 2, bills: 3 });
  });

  it("audits only the moved group's new place", async () => {
    await moveCategoryGroup(form({ categoryGroupId: "savings", beforeCategoryGroupId: "bills" }));

    const entries = jest.mocked(prisma.auditEntry.create).mock.calls.map(([args]) => args.data);
    expect(entries).toEqual([
      expect.objectContaining({
        entityType: "CATEGORY_GROUP",
        entityId: "savings",
        action: "updated",
        changes: { sortOrder: [3, 0] },
      }),
    ]);
  });

  it("does nothing when a group is dropped before itself", async () => {
    await moveCategoryGroup(form({ categoryGroupId: "fun", beforeCategoryGroupId: "fun" }));

    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("refuses to move Credit Card Payments", async () => {
    await expect(moveCategoryGroup(form({ categoryGroupId: "cards", beforeCategoryGroupId: "bills" }))).rejects.toThrow();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("refuses to move the Inflow group", async () => {
    await expect(moveCategoryGroup(form({ categoryGroupId: "inflow" }))).rejects.toThrow();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("requires a group id", async () => {
    await expect(moveCategoryGroup(form({}))).rejects.toThrow("categoryGroupId is required");
  });
});
