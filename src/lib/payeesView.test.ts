import { loadPayeesView } from "./payeesView";
import { prisma } from "@/lib/prisma";
import { STARTING_BALANCE_PAYEE } from "./payees";

jest.mock("@/lib/prisma", () => ({ prisma: { payee: { findMany: jest.fn() } } }));

function payee(id: string, name: string, transactions: number, scheduled = 0, hidden = false, renameRules: object[] = []) {
  return { id, name, hidden, _count: { transactions, scheduledTransactions: scheduled }, renameRules };
}

describe("loadPayeesView (#274)", () => {
  it("lists the Budget's payees in name order with their usage and locks", async () => {
    jest.mocked(prisma.payee.findMany).mockResolvedValue([
      payee("p1", "zara", 2, 0, false, [{ id: "r1", kind: "CONTAINS", text: "ZARA" }]),
      payee("p2", STARTING_BALANCE_PAYEE, 3),
      payee("p3", "Amazon", 0, 1, true),
    ] as never);

    const rows = await loadPayeesView("b1");

    expect(prisma.payee.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { budgetId: "b1" } }));
    // #276: each payee's rename rules, oldest first.
    expect(jest.mocked(prisma.payee.findMany).mock.calls[0][0]).toMatchObject({
      select: { renameRules: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] } },
    });
    expect(rows).toEqual([
      { id: "p3", name: "Amazon", hidden: true, locked: false, transactionCount: 0, scheduledCount: 1, renameRules: [] },
      { id: "p2", name: STARTING_BALANCE_PAYEE, hidden: false, locked: true, transactionCount: 3, scheduledCount: 0, renameRules: [] },
      {
        id: "p1",
        name: "zara",
        hidden: false,
        locked: false,
        transactionCount: 2,
        scheduledCount: 0,
        renameRules: [{ id: "r1", kind: "CONTAINS", text: "ZARA" }],
      },
    ]);
  });
});
