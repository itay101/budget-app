import type { Prisma } from "@prisma/client";
import { auditedCreate, diffFields, recordAuditEntries } from "@/lib/audit";
import type { SplitLine } from "@/lib/splitLines";
import { assertCategoryUsable } from "@/lib/systemCategories";
import { applyBalanceDeltas } from "./ledger";
import { createTransferPair } from "./transfers";

type Tx = Prisma.TransactionClient;

/** The split a line is written under: its account, date and budget side. */
type SplitParent = { id: string; accountId: string; date: Date; onBudget: boolean };

/** Shown when a split line, or a split Transfer's counterpart, is edited directly. */
const SPLIT_LINE_EDIT_MESSAGE = "Edit this from the split it belongs to.";

function splitCounterpartMessage(splitAccountName: string): string {
  return `This is part of a split in ${splitAccountName}. Edit or delete it there.`;
}

/**
 * Refuses a direct edit or delete of a row the split owns (ADR 0016): one
 * of its lines, or the other account's row of a split Transfer line.
 */
/**
 * Refuses a split's line: its flag and cleared status belong to the split
 * (ADR 0016), so per-row flag and reconcile actions don't apply to it. A
 * split Transfer's counterpart is a row of its own account and passes.
 */
export function assertNotSplitLine(row: { parentTransactionId: string | null }): void {
  if (row.parentTransactionId) throw new Error(SPLIT_LINE_EDIT_MESSAGE);
}

export function assertNotOwnedBySplit(row: {
  parentTransactionId: string | null;
  transferTransaction: { parentTransactionId: string | null; account: { name: string } } | null;
}): void {
  assertNotSplitLine(row);
  if (row.transferTransaction?.parentTransactionId) {
    throw new Error(splitCounterpartMessage(row.transferTransaction.account.name));
  }
}

/** The select assertNotOwnedBySplit reads. */
export const splitOwnershipSelect = {
  parentTransactionId: true,
  transferTransaction: {
    select: { parentTransactionId: true, account: { select: { name: true } } },
  },
} as const satisfies Prisma.TransactionSelect;

/**
 * Writes `lines` under `parent` (#244 / ADR 0016). An ordinary line is a
 * row with the parent's account and date. A Transfer line goes through
 * createTransferPair, which pairs it with a top-level row in the other
 * account and applies ADR 0007's category rule. No line moves the
 * parent's account balance. Returns the other accounts Transfer lines
 * touched.
 */
export async function createSplitLines(
  tx: Tx,
  {
    budgetId,
    actorId,
    parent,
    lines,
  }: { budgetId: string; actorId: string; parent: SplitParent; lines: SplitLine[] },
): Promise<string[]> {
  const touched: string[] = [];
  for (const line of lines) {
    if (line.transferAccountId) {
      touched.push(await createTransferLine(tx, { budgetId, actorId, parent, line }));
      continue;
    }
    await assertCategoryUsable(tx, line.categoryId, { budgetId, accountId: parent.accountId });
    const fields = {
      accountId: parent.accountId,
      payeeId: null,
      categoryId: line.categoryId,
      date: parent.date,
      amount: line.amount,
      memo: line.memo,
      parentTransactionId: parent.id,
    };
    await auditedCreate({
      tx,
      budgetId,
      entityType: "TRANSACTION",
      actorId,
      apply: () => tx.transaction.create({ data: fields }),
      entityId: (row) => row.id,
      fields: () => fields,
    });
  }
  return touched;
}

async function createTransferLine(
  tx: Tx,
  { budgetId, actorId, parent, line }: { budgetId: string; actorId: string; parent: SplitParent; line: SplitLine },
): Promise<string> {
  const other = await tx.account.findFirst({
    where: { id: line.transferAccountId!, budgetId, closed: false, NOT: { id: parent.accountId } },
    select: { id: true, name: true, onBudget: true, closed: true },
  });
  if (!other) throw new Error("Transfer account not found");
  if (line.categoryId) {
    // The category sits on the on-budget side (ADR 0007).
    await assertCategoryUsable(tx, line.categoryId, {
      budgetId,
      accountId: parent.onBudget ? parent.accountId : other.id,
    });
  }
  await createTransferPair(tx, {
    budgetId,
    actorId,
    fromAccountId: parent.accountId,
    fromOnBudget: parent.onBudget,
    other,
    date: parent.date,
    amount: line.amount,
    memo: line.memo,
    categoryId: line.categoryId,
    linkTransactionId: null,
    parentTransactionId: parent.id,
  });
  return other.id;
}

const lineSelect = {
  id: true,
  accountId: true,
  amount: true,
  date: true,
  categoryId: true,
  memo: true,
  transferTransaction: {
    select: { id: true, accountId: true, amount: true, date: true, payeeId: true, categoryId: true, memo: true },
  },
} as const satisfies Prisma.TransactionSelect;

/**
 * Deletes every line of a split and each Transfer line's counterpart, one
 * audit entry per row, and backs the counterparts out of their accounts'
 * balances (the lines themselves never moved one). Links are cleared
 * first, so the counterpart trigger stays out of it. Returns the other
 * accounts touched.
 */
export async function deleteSplitLines(
  tx: Tx,
  { budgetId, actorId, parentId }: { budgetId: string; actorId: string; parentId: string },
): Promise<string[]> {
  const lines = await tx.transaction.findMany({
    where: { parentTransactionId: parentId },
    select: lineSelect,
  });
  if (lines.length === 0) return [];
  const twins = lines.flatMap((line) => (line.transferTransaction ? [line.transferTransaction] : []));
  const ids = [...lines.map((line) => line.id), ...twins.map((twin) => twin.id)];

  await tx.transaction.updateMany({ where: { id: { in: ids } }, data: { transferTransactionId: null } });
  await tx.transaction.deleteMany({ where: { id: { in: ids } } });
  await recordAuditEntries(tx, [
    ...lines.map(({ id, transferTransaction, ...before }) =>
      deletedEntry(budgetId, actorId, id, {
        ...before,
        parentTransactionId: parentId,
        transferTransactionId: transferTransaction?.id ?? null,
      }),
    ),
    ...twins.map(({ id, ...before }) => deletedEntry(budgetId, actorId, id, before)),
  ]);

  const deltas = new Map<string, number>();
  for (const twin of twins) deltas.set(twin.accountId, (deltas.get(twin.accountId) ?? 0) - twin.amount);
  await applyBalanceDeltas(tx, deltas);
  return [...deltas.keys()];
}

function deletedEntry(budgetId: string, actorId: string, entityId: string, before: Record<string, unknown>) {
  return {
    budgetId,
    entityType: "TRANSACTION" as const,
    entityId,
    action: "deleted",
    actorId,
    changes: diffFields(before, {}),
  };
}

/**
 * Moves a split's lines, and each Transfer line's counterpart, to the
 * parent's new date (ADR 0016: a line always has its parent's date).
 */
export async function moveSplitLinesDate(
  tx: Tx,
  { budgetId, actorId, parentId, date }: { budgetId: string; actorId: string; parentId: string; date: Date },
): Promise<void> {
  const lines = await tx.transaction.findMany({
    where: { parentTransactionId: parentId },
    select: { id: true, date: true, transferTransaction: { select: { id: true, date: true } } },
  });
  const rows = lines.flatMap((line) => [line, ...(line.transferTransaction ? [line.transferTransaction] : [])]);
  const moved = rows.filter((row) => row.date.getTime() !== date.getTime());
  if (moved.length === 0) return;
  await tx.transaction.updateMany({ where: { id: { in: moved.map((row) => row.id) } }, data: { date } });
  await recordAuditEntries(
    tx,
    moved.map((row) => ({
      budgetId,
      entityType: "TRANSACTION" as const,
      entityId: row.id,
      action: "updated",
      actorId,
      changes: diffFields({ date: row.date }, { date }),
    })),
  );
}
