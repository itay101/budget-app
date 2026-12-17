import { prisma } from "@/lib/prisma";
import { isLockedPayeeName } from "@/lib/payeeManagement";
import type { RenameRuleKind } from "@/lib/payeeRenameRules";

export type RenameRuleRow = { id: string; kind: RenameRuleKind; text: string };

export type PayeeRow = {
  id: string;
  name: string;
  hidden: boolean;
  /** Starting Balance and Reconciliation Balance Adjustment (ADR 0020). */
  locked: boolean;
  /** Transaction rows that use it, split lines included (ADR 0016). */
  transactionCount: number;
  scheduledCount: number;
  /** Its Payee Rename Rules (#276, ADR 0021), oldest first. */
  renameRules: RenameRuleRow[];
};

/**
 * Every payee of the Budget for the Payees page (#274), with how many
 * transactions and Scheduled Transactions use each one and its rename
 * rules, in name order (case-insensitive, the reader's alphabet).
 */
export async function loadPayeesView(budgetId: string): Promise<PayeeRow[]> {
  const payees = await prisma.payee.findMany({
    where: { budgetId },
    select: {
      id: true,
      name: true,
      hidden: true,
      _count: { select: { transactions: true, scheduledTransactions: true } },
      renameRules: {
        select: { id: true, kind: true, text: true },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      },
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
