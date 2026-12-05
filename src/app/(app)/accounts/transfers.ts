import type { Prisma } from "@prisma/client";
import {
  auditedCreate,
  auditedDelete,
  auditedUpdate,
  diffFields,
  recordAuditEntries,
} from "@/lib/audit";
import {
  parseTransferPayeeName,
  transferCategoryError,
  transferCategoryRule,
  transferLinkMatchWindow,
  transferPayeeName,
} from "@/lib/transfers";
import { applyBalanceDelta, applyBalanceDeltas } from "./ledger";

type Tx = Prisma.TransactionClient;

export type TransferTargetAccount = {
  id: string;
  name: string;
  onBudget: boolean;
  closed: boolean;
};

/**
 * Resolves a "Transfer: <name>" payee picker choice to another Account in
 * the same budget (#138). Closed accounts aren't offered for new
 * Transfers, but an existing pair whose twin account later closed stays
 * intact — callers that already have a link don't use this.
 */
export async function resolveTransferTarget(
  tx: Tx,
  budgetId: string,
  fromAccountId: string,
  payeeName: string,
): Promise<TransferTargetAccount | null> {
  const otherName = parseTransferPayeeName(payeeName);
  if (!otherName) return null;

  const other = await tx.account.findFirst({
    where: {
      budgetId,
      name: otherName,
      id: { not: fromAccountId },
      closed: false,
    },
    select: { id: true, name: true, onBudget: true, closed: true },
  });
  return other;
}

/**
 * Unlinked rows in `otherAccountId` with the opposite amount, dated within
 * the match window of `date` — candidates to link instead of creating a
 * duplicate twin (#138 / #223).
 */
export async function findTransferLinkCandidates(
  tx: Tx,
  {
    otherAccountId,
    amount,
    date,
  }: { otherAccountId: string; amount: number; date: Date },
) {
  const window = transferLinkMatchWindow(date);
  return tx.transaction.findMany({
    where: {
      accountId: otherAccountId,
      amount: -amount,
      transferTransactionId: null,
      // Neither a split nor one of its lines can be a Transfer's twin (ADR 0016).
      parentTransactionId: null,
      splitLines: { none: {} },
      date: { gte: window.gte, lte: window.lte },
    },
    orderBy: { date: "desc" },
    select: {
      id: true,
      date: true,
      amount: true,
      memo: true,
      categoryId: true,
    },
  });
}

function categoryIdsForPair(
  fromOnBudget: boolean,
  toOnBudget: boolean,
  fromCategoryId: string | null,
): { fromCategoryId: string | null; toCategoryId: string | null } {
  const rule = transferCategoryRule(fromOnBudget, toOnBudget);
  const fromError = transferCategoryError(rule.from, fromCategoryId);
  if (fromError) throw new Error(fromError);
  // The twin never carries a category on create: on↔off puts the category
  // on the on-budget side only, and when the user is entering from the
  // off-budget account the form's categoryId is that required on-budget
  // category — applied to the twin below.
  if (rule.from === "required") {
    return { fromCategoryId, toCategoryId: null };
  }
  if (rule.to === "required") {
    return { fromCategoryId: null, toCategoryId: fromCategoryId };
  }
  return { fromCategoryId: null, toCategoryId: null };
}

/**
 * Creates both Transfer rows (or links an existing twin), updates both
 * account balances, and writes one TRANSACTION audit entry per row.
 *
 * `linkTransactionId`, when set, must be an unlinked candidate in the
 * other account with the opposite amount; its date/memo are overwritten
 * with the mirrored shared fields.
 *
 * `parentTransactionId`, when set, makes the from row a line of that split
 * (ADR 0016): it's created under the parent and doesn't move the from
 * account's balance, which the parent already carries. Lines never link
 * an existing row.
 */
export async function createTransferPair(
  tx: Tx,
  {
    budgetId,
    actorId,
    fromAccountId,
    fromOnBudget,
    other,
    date,
    amount,
    memo,
    categoryId,
    linkTransactionId,
    parentTransactionId = null,
    auditExtra = {},
  }: {
    budgetId: string;
    actorId: string;
    fromAccountId: string;
    fromOnBudget: boolean;
    other: TransferTargetAccount;
    date: Date;
    amount: number;
    memo: string | null;
    categoryId: string | null;
    linkTransactionId: string | null;
    parentTransactionId?: string | null;
    /** Extra fields for both rows' "created" audit diffs, e.g. the
     * `scheduledTransactionId` an entered schedule leaves (ADR 0015). */
    auditExtra?: Record<string, unknown>;
  },
): Promise<{ fromId: string; toId: string }> {
  const { fromCategoryId, toCategoryId } = categoryIdsForPair(
    fromOnBudget,
    other.onBudget,
    categoryId,
  );

  if (linkTransactionId && parentTransactionId) {
    throw new Error("A split line can't link an existing transaction");
  }

  if (linkTransactionId) {
    const candidate = await tx.transaction.findFirst({
      where: {
        id: linkTransactionId,
        accountId: other.id,
        amount: -amount,
        transferTransactionId: null,
        parentTransactionId: null,
        splitLines: { none: {} },
      },
      select: {
        id: true,
        date: true,
        amount: true,
        memo: true,
        categoryId: true,
        payeeId: true,
      },
    });
    if (!candidate) {
      throw new Error("That transaction can't be linked as this transfer");
    }

    const from = await auditedCreate({
      tx,
      budgetId,
      entityType: "TRANSACTION",
      actorId,
      apply: () =>
        tx.transaction.create({
          data: {
            accountId: fromAccountId,
            payeeId: null,
            categoryId: fromCategoryId,
            date,
            amount,
            memo,
            transferTransactionId: candidate.id,
          },
        }),
      entityId: (t) => t.id,
      fields: (t) => ({
        accountId: fromAccountId,
        payeeId: null,
        categoryId: fromCategoryId,
        date,
        amount,
        memo,
        transferTransactionId: t.transferTransactionId,
      }),
    });

    await auditedUpdate({
      tx,
      budgetId,
      entityType: "TRANSACTION",
      entityId: candidate.id,
      actorId,
      before: {
        date: candidate.date,
        memo: candidate.memo,
        categoryId: candidate.categoryId,
        payeeId: candidate.payeeId,
        transferTransactionId: null,
      },
      after: {
        date,
        memo,
        categoryId: toCategoryId,
        payeeId: null,
        transferTransactionId: from.id,
      },
      apply: () =>
        tx.transaction.update({
          where: { id: candidate.id },
          data: {
            date,
            memo,
            categoryId: toCategoryId,
            payeeId: null,
            transferTransactionId: from.id,
          },
        }),
    });

    // Linking reuses the other account's existing amount, so only this
    // account's balance moves.
    await applyBalanceDelta(tx, fromAccountId, amount);
    return { fromId: from.id, toId: candidate.id };
  }

  // Create both rows first (links null), then wire the self-link. Creating
  // with a forward reference isn't possible until both ids exist.
  const line = parentTransactionId ? { parentTransactionId } : {};
  const from = await tx.transaction.create({
    data: {
      accountId: fromAccountId,
      payeeId: null,
      categoryId: fromCategoryId,
      date,
      amount,
      memo,
      ...line,
    },
  });
  const to = await tx.transaction.create({
    data: {
      accountId: other.id,
      payeeId: null,
      categoryId: toCategoryId,
      date,
      amount: -amount,
      memo,
    },
  });
  await tx.transaction.update({
    where: { id: from.id },
    data: { transferTransactionId: to.id },
  });
  await tx.transaction.update({
    where: { id: to.id },
    data: { transferTransactionId: from.id },
  });

  await recordAuditEntries(tx, [
    {
      budgetId,
      entityType: "TRANSACTION",
      entityId: from.id,
      action: "created",
      actorId,
      changes: diffFields(
        {},
        {
          accountId: fromAccountId,
          payeeId: null,
          categoryId: fromCategoryId,
          date,
          amount,
          memo,
          transferTransactionId: to.id,
          ...line,
          ...auditExtra,
        },
      ),
    },
    {
      budgetId,
      entityType: "TRANSACTION",
      entityId: to.id,
      action: "created",
      actorId,
      changes: diffFields(
        {},
        {
          accountId: other.id,
          payeeId: null,
          categoryId: toCategoryId,
          date,
          amount: -amount,
          memo,
          transferTransactionId: from.id,
          ...auditExtra,
        },
      ),
    },
  ]);

  await applyBalanceDeltas(
    tx,
    new Map([
      // A split line's amount is already in its parent's (ADR 0016).
      [fromAccountId, parentTransactionId ? 0 : amount],
      [other.id, -amount],
    ]),
  );

  return { fromId: from.id, toId: to.id };
}

/**
 * Mirrors shared Transfer fields onto the twin, and optionally moves the
 * twin to a new account when the payee becomes "Transfer: <other>".
 */
// fallow-ignore-next-line complexity
export async function updateTransferPair(
  tx: Tx,
  {
    budgetId,
    actorId,
    row,
    twin,
    data,
    newOtherAccount,
  }: {
    budgetId: string;
    actorId: string;
    row: {
      id: string;
      accountId: string;
      amount: number;
      date: Date;
      categoryId: string | null;
      memo: string | null;
      transferTransactionId: string;
      account: { onBudget: boolean };
    };
    twin: {
      id: string;
      accountId: string;
      amount: number;
      date: Date;
      categoryId: string | null;
      memo: string | null;
      payeeId: string | null;
      account: { onBudget: boolean };
    };
    data: {
      date?: Date;
      memo?: string | null;
      amount?: number;
      categoryId?: string | null;
    };
    newOtherAccount: TransferTargetAccount | null;
  },
): Promise<string[]> {
  const touchedAccountIds = new Set<string>([row.accountId, twin.accountId]);

  if (data.categoryId !== undefined) {
    const rule = transferCategoryRule(row.account.onBudget, twin.account.onBudget);
    const error = transferCategoryError(rule.from, data.categoryId);
    if (error) throw new Error(error);
  }

  const rowAfter = {
    date: data.date ?? row.date,
    memo: data.memo !== undefined ? data.memo : row.memo,
    amount: data.amount ?? row.amount,
    categoryId: data.categoryId !== undefined ? data.categoryId : row.categoryId,
  };

  await auditedUpdate({
    tx,
    budgetId,
    entityType: "TRANSACTION",
    entityId: row.id,
    actorId,
    before: {
      date: row.date,
      memo: row.memo,
      amount: row.amount,
      categoryId: row.categoryId,
    },
    after: rowAfter,
    apply: () =>
      tx.transaction.update({
        where: { id: row.id },
        data: rowAfter,
      }),
  });

  if (rowAfter.amount !== row.amount) {
    await applyBalanceDelta(tx, row.accountId, rowAfter.amount - row.amount);
  }

  const twinAccountId = newOtherAccount?.id ?? twin.accountId;
  if (newOtherAccount && newOtherAccount.id !== twin.accountId) {
    touchedAccountIds.add(newOtherAccount.id);
  }

  const twinOnBudget = newOtherAccount?.onBudget ?? twin.account.onBudget;
  const rule = transferCategoryRule(row.account.onBudget, twinOnBudget);
  {
    const error = transferCategoryError(rule.from, rowAfter.categoryId);
    if (error) throw new Error(error);
  }
  // Twin category: none when the rule forbids it; otherwise keep whatever
  // the twin already has (required on-budget category stays on that side).
  const twinCategoryId = rule.to === "none" ? null : twin.categoryId;
  if (rule.to === "required" && twinCategoryId === null) {
    throw new Error("Categorize the on-budget side of this transfer");
  }

  const twinAfter = {
    date: rowAfter.date,
    memo: rowAfter.memo,
    amount: -rowAfter.amount,
    accountId: twinAccountId,
    categoryId: twinCategoryId,
    payeeId: null as string | null,
  };

  await auditedUpdate({
    tx,
    budgetId,
    entityType: "TRANSACTION",
    entityId: twin.id,
    actorId,
    before: {
      date: twin.date,
      memo: twin.memo,
      amount: twin.amount,
      accountId: twin.accountId,
      categoryId: twin.categoryId,
      payeeId: twin.payeeId,
    },
    after: twinAfter,
    apply: () =>
      tx.transaction.update({
        where: { id: twin.id },
        data: twinAfter,
      }),
  });

  // Balance: remove old twin amount from old account, apply new twin amount
  // to (possibly new) account.
  if (twin.accountId !== twinAccountId || twinAfter.amount !== twin.amount) {
    await applyBalanceDelta(tx, twin.accountId, -twin.amount);
    await applyBalanceDelta(tx, twinAccountId, twinAfter.amount);
  }

  return [...touchedAccountIds];
}

/**
 * Deletes both rows of a Transfer and backs their amounts out of each
 * account's cached balance. One audit entry per row.
 */
export async function deleteTransferPair(
  tx: Tx,
  {
    budgetId,
    actorId,
    row,
    twin,
  }: {
    budgetId: string;
    actorId: string;
    row: {
      id: string;
      accountId: string;
      amount: number;
      date: Date;
      payeeId: string | null;
      categoryId: string | null;
      memo: string | null;
      transferTransactionId: string | null;
    };
    twin: {
      id: string;
      accountId: string;
      amount: number;
      date: Date;
      payeeId: string | null;
      categoryId: string | null;
      memo: string | null;
      transferTransactionId: string | null;
    };
  },
): Promise<string[]> {
  // Clear the self-links first so ON DELETE SET NULL doesn't race the
  // second delete, then remove both rows.
  await tx.transaction.update({
    where: { id: row.id },
    data: { transferTransactionId: null },
  });
  await tx.transaction.update({
    where: { id: twin.id },
    data: { transferTransactionId: null },
  });

  await auditedDelete({
    tx,
    budgetId,
    entityType: "TRANSACTION",
    entityId: row.id,
    actorId,
    before: {
      accountId: row.accountId,
      date: row.date,
      payeeId: row.payeeId,
      categoryId: row.categoryId,
      memo: row.memo,
      amount: row.amount,
      transferTransactionId: twin.id,
    },
    apply: () => tx.transaction.delete({ where: { id: row.id } }),
  });
  await auditedDelete({
    tx,
    budgetId,
    entityType: "TRANSACTION",
    entityId: twin.id,
    actorId,
    before: {
      accountId: twin.accountId,
      date: twin.date,
      payeeId: twin.payeeId,
      categoryId: twin.categoryId,
      memo: twin.memo,
      amount: twin.amount,
      transferTransactionId: row.id,
    },
    apply: () => tx.transaction.delete({ where: { id: twin.id } }),
  });

  await applyBalanceDeltas(
    tx,
    new Map([
      [row.accountId, -row.amount],
      [twin.accountId, -twin.amount],
    ]),
  );

  return [row.accountId, twin.accountId];
}

/**
 * Unlinks a Transfer by deleting the twin and clearing this row's link,
 * after the user confirmed switching to an ordinary payee (#138).
 */
export async function unlinkTransferKeepingRow(
  tx: Tx,
  {
    budgetId,
    actorId,
    rowId,
    twin,
  }: {
    budgetId: string;
    actorId: string;
    rowId: string;
    twin: {
      id: string;
      accountId: string;
      amount: number;
      date: Date;
      payeeId: string | null;
      categoryId: string | null;
      memo: string | null;
    };
  },
): Promise<string> {
  await tx.transaction.update({
    where: { id: rowId },
    data: { transferTransactionId: null },
  });
  await tx.transaction.update({
    where: { id: twin.id },
    data: { transferTransactionId: null },
  });

  await auditedDelete({
    tx,
    budgetId,
    entityType: "TRANSACTION",
    entityId: twin.id,
    actorId,
    before: {
      accountId: twin.accountId,
      date: twin.date,
      payeeId: twin.payeeId,
      categoryId: twin.categoryId,
      memo: twin.memo,
      amount: twin.amount,
      transferTransactionId: rowId,
    },
    apply: () => tx.transaction.delete({ where: { id: twin.id } }),
  });
  await applyBalanceDelta(tx, twin.accountId, -twin.amount);
  return twin.accountId;
}

