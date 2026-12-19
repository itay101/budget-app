import type { Prisma } from "@prisma/client";
import { diffFields, recordAuditEntries } from "@/lib/audit";
import { applyBalanceDeltas } from "./ledger";

type Tx = Prisma.TransactionClient;

/**
 * Hard-deletes transaction rows and records each as a TRANSACTION
 * "deleted" AuditEntry (ADR 0002). Transfer links are cleared first: the
 * pair FK is deferred and an AFTER DELETE trigger removes a counterpart
 * (ADR 0007), so callers pass both sides they mean to delete. Moves no
 * balance; see moveBalancesBack.
 */
export async function deleteTransactionRows(
  tx: Tx,
  { budgetId, actorId, rows }: { budgetId: string; actorId: string; rows: { id: string; before: Record<string, unknown> }[] },
): Promise<void> {
  if (rows.length === 0) return;
  const ids = rows.map((row) => row.id);
  await tx.transaction.updateMany({ where: { id: { in: ids } }, data: { transferTransactionId: null } });
  await tx.transaction.deleteMany({ where: { id: { in: ids } } });
  await recordAuditEntries(
    tx,
    rows.map(({ id, before }) => ({
      budgetId,
      entityType: "TRANSACTION" as const,
      entityId: id,
      action: "deleted",
      actorId,
      changes: diffFields(before, {}),
    })),
  );
}

/**
 * Takes deleted rows' amounts back out of their accounts' cached balances,
 * summed per account. Returns the accounts it touched.
 */
export async function moveBalancesBack(
  tx: Tx,
  rows: { accountId: string; amount: number }[],
): Promise<string[]> {
  const deltas = new Map<string, number>();
  for (const row of rows) deltas.set(row.accountId, (deltas.get(row.accountId) ?? 0) - row.amount);
  await applyBalanceDeltas(tx, deltas);
  return [...deltas.keys()];
}
