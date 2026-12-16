import { prisma } from "@/lib/prisma";
import { isLockedPayeeName } from "@/lib/payeeManagement";

export type PayeeRow = {
  id: string;
  name: string;
  hidden: boolean;
  /** Starting Balance and Reconciliation Balance Adjustment (ADR 0020). */
  locked: boolean;
  /** Transaction rows that use it, split lines included (ADR 0016). */
  transactionCount: number;
  scheduledCount: number;
};

/**
 * Every payee of the Budget for the Payees page (#274), with how many
 * transactions and Scheduled Transactions use each one, in name order
 * (case-insensitive, the reader's alphabet).
 */
export async function loadPayeesView(budgetId: string): Promise<PayeeRow[]> {
  const payees = await prisma.payee.findMany({
    where: { budgetId },
    select: {
      id: true,
      name: true,
      hidden: true,
      _count: { select: { transactions: true, scheduledTransactions: true } },
    },
  });
  return payees
    .map(({ _count, ...payee }) => ({
      ...payee,
      locked: isLockedPayeeName(payee.name),
      transactionCount: _count.transactions,
      scheduledCount: _count.scheduledTransactions,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
}
