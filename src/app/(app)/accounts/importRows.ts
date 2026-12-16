// File Import's writes (#35, #272 / ADR 0019), kept apart from ./actions so
// the server action there stays a thin parse-and-authorize shell.

import type { Prisma } from "@prisma/client";
import { diffFields, recordAuditEntries } from "@/lib/audit";
import { numberToMilliunits } from "@/lib/money";
import { MATCH_WINDOW_DAYS, matchImportRows } from "@/lib/importMatch";
import { applyBalanceDelta, findOrCreatePayee } from "./ledger";

export type ImportRow = {
  date: string; // ISO "yyyy-mm-dd"
  payeeName: string;
  memo: string;
  amount: number; // dollars, sign included - same convention createTransaction's "amount" field uses
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** What a match candidate (ADR 0019) needs to be, besides its date range. */
function matchCandidateWhere(accountId: string): Prisma.TransactionWhereInput {
  return {
    accountId,
    // A split's lines aren't rows of the statement; its parent is (ADR 0016).
    parentTransactionId: null,
    cleared: "UNCLEARED",
    importedDate: null,
    matchedAt: null,
  };
}

/** The rows' date range, widened by the match window on both sides. */
function matchDateRange(rows: readonly ImportRow[]): { gte: Date; lte: Date } {
  const times = rows.map((r) => new Date(r.date).getTime());
  const window = MATCH_WINDOW_DAYS * DAY_MS;
  return {
    gte: new Date(Math.min(...times) - window),
    lte: new Date(Math.max(...times) + window),
  };
}

type Payees = (name: string) => Promise<string | null>;

/** Find-or-create per payee name, cached for one import (names repeat a lot). */
function payeeLookup(
  tx: Prisma.TransactionClient,
  budgetId: string,
  actorId: string,
): Payees {
  const cache = new Map<string, string>();
  return async (rawName) => {
    const name = rawName.trim();
    if (!name) return null;
    const key = name.toLowerCase();
    const cached = cache.get(key);
    if (cached) return cached;
    // ADR 0020: an imported name reuses a Hidden Payee without un-hiding it.
    const id = await findOrCreatePayee(tx, budgetId, name, actorId, { unhide: false });
    cache.set(key, id);
    return id;
  };
}

/** The file's values every imported row keeps (ADR 0019). */
function importedFields(row: ImportRow, amount: number) {
  return {
    importedDate: new Date(row.date),
    importedAmount: amount,
    importedPayeeName: row.payeeName.trim() || null,
    importedMemo: row.memo.trim() || null,
  };
}

/**
 * Writes one File Import into `accountId` inside `tx` (ADR 0019). Each row
 * either merges into the transaction `matchImportRows` paired it with
 * (Cleared, Unapproved, the file's values stored, no balance change) or is
 * created Cleared and Unapproved. The account's cached balance moves once,
 * by the created rows' total. Every write is audited.
 */
export async function writeImportRows(
  tx: Prisma.TransactionClient,
  {
    accountId,
    budgetId,
    actorId,
    rows,
  }: { accountId: string; budgetId: string; actorId: string; rows: ImportRow[] },
): Promise<void> {
  const candidates = await tx.transaction.findMany({
    where: { ...matchCandidateWhere(accountId), date: matchDateRange(rows) },
    select: { id: true, date: true, amount: true, approved: true, createdAt: true },
  });
  const byId = new Map(candidates.map((c) => [c.id, c]));
  const matches = matchImportRows(
    rows.map((r) => ({ date: r.date, amount: numberToMilliunits(r.amount) })),
    candidates.map((c) => ({ ...c, date: c.date.toISOString().slice(0, 10) })),
  );

  const payeeId = payeeLookup(tx, budgetId, actorId);
  const auditEntries = [];
  let total = 0;
  const now = new Date();

  for (const [index, row] of rows.entries()) {
    const amount = numberToMilliunits(row.amount);
    const imported = importedFields(row, amount);
    const matched = matches[index] ? byId.get(matches[index]) : undefined;

    if (matched) {
      const after = { cleared: "CLEARED" as const, approved: false, ...imported, matchedAt: now };
      // Re-checked in the write, so a row cleared or matched since the
      // candidates were read gets imported as a new row instead.
      const { count } = await tx.transaction.updateMany({
        where: { id: matched.id, ...matchCandidateWhere(accountId) },
        data: after,
      });
      if (count === 1) {
        auditEntries.push({
          budgetId,
          entityType: "TRANSACTION" as const,
          entityId: matched.id,
          action: "updated",
          actorId,
          changes: diffFields(
            {
              cleared: "UNCLEARED",
              approved: matched.approved,
              importedDate: null,
              importedPayeeName: null,
              importedMemo: null,
              importedAmount: null,
              matchedAt: null,
            },
            after,
          ),
        });
        continue;
      }
    }

    const data = {
      accountId,
      payeeId: await payeeId(row.payeeName),
      date: new Date(row.date),
      amount,
      memo: row.memo.trim() || null,
      cleared: "CLEARED" as const,
      approved: false,
      ...imported,
    };
    const transaction = await tx.transaction.create({ data });
    auditEntries.push({
      budgetId,
      entityType: "TRANSACTION" as const,
      entityId: transaction.id,
      action: "created",
      actorId,
      changes: diffFields({}, data),
    });
    total += amount;
  }

  await recordAuditEntries(tx, auditEntries);
  if (total !== 0) await applyBalanceDelta(tx, accountId, total);
}
