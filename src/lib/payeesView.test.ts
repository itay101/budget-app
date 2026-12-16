import { loadPayeesView } from "./payeesView";
import { prisma } from "@/lib/prisma";
import { STARTING_BALANCE_PAYEE } from "./payees";

jest.mock("@/lib/prisma", () => ({ prisma: { payee: { findMany: jest.fn() } } }));

function payee(id: string, name: string, transactions: number, scheduled = 0, hidden = false) {
  return { id, name, hidden, _count: { transactions, scheduledTransactions: scheduled } };
}

describe("loadPayeesView (#274)", () => {
  it("lists the Budget's payees in name order with their usage and locks", async () => {
    jest.mocked(prisma.payee.findMany).mockResolvedValue([
      payee("p1", "zara", 2),
      payee("p2", STARTING_BALANCE_PAYEE, 3),
      payee("p3", "Amazon", 0, 1, true),
    ] as never);

    const rows = await loadPayeesView("b1");

    expect(prisma.payee.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { budgetId: "b1" } }));
    expect(rows).toEqual([
      { id: "p3", name: "Amazon", hidden: true, locked: false, transactionCount: 0, scheduledCount: 1 },
      { id: "p2", name: STARTING_BALANCE_PAYEE, hidden: false, locked: true, transactionCount: 3, scheduledCount: 0 },
      { id: "p1", name: "zara", hidden: false, locked: false, transactionCount: 2, scheduledCount: 0 },
    ]);
  });
});
