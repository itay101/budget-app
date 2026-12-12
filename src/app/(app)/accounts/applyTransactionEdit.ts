import type { Prisma } from "@prisma/client";
import {
  auditedDelete,
  auditedUpdate,
} from "@/lib/audit";
import { assertCategoryUsable } from "@/lib/systemCategories";
import { SPLIT_CATEGORY_VALUE } from "@/lib/splitLines";
import { parseTransferPayeeName } from "@/lib/transfers";
import { applyBalanceDelta, findOrCreatePayee } from "./ledger";
import { deleteSplitLines, moveSplitLinesDate } from "./splitTransactions";
import {
  createTransferPair,
  resolveTransferTarget,
  unlinkTransferKeepingRow,
  updateTransferPair,
} from "./transfers";

type Tx = Prisma.TransactionClient;

type EditableFields = {
  date?: Date;
  payeeId?: string | null;
  categoryId?: string | null;
  memo?: string | null;
  amount?: number;
};

type LoadedTransaction = {
  accountId: string;
  amount: number;
  date: Date;
  payeeId: string | null;
  categoryId: string | null;
  memo: string | null;
  transferTransactionId: string | null;
  account: { budgetId: string; onBudget: boolean };
  // How many lines it has when it's a split (#244 / ADR 0016).
  _count?: { splitLines: number };
};

/**
 * The body of updateTransaction's prisma.$transaction: Transfer mirroring,
 * unlink, convert-to-transfer, or an ordinary field update (#223 / #138).
 * Kept out of actions.ts so that file's cyclomatic complexity stays below
 * the fallow audit gate.
 */
export async function applyTransactionEdit(
  tx: Tx,
  {
    transactionId,
    transaction,
    budgetId,
    actorId,
    data,
    payeeName,
    confirmUnlink,
    linkTransactionId,
  }: {
    transactionId: string;
    transaction: LoadedTransaction;
    budgetId: string;
    actorId: string;
    data: EditableFields;
    payeeName: string | undefined;
    confirmUnlink: boolean;
    linkTransactionId: string | null;
  },
): Promise<string[]> {
  if (data.categoryId === SPLIT_CATEGORY_VALUE) {
    throw new Error("Save the split's lines to split this transaction");
  }

  if (transaction._count?.splitLines) {
    return editSplitParent(tx, { transactionId, transaction, budgetId, actorId, data, payeeName });
  }

  if (transaction.transferTransactionId) {
    return editExistingTransfer(tx, {
      transactionId,
      transaction,
      budgetId,
      actorId,
      data,
      payeeName,
      confirmUnlink,
    });
  }

  if (payeeName !== undefined && parseTransferPayeeName(payeeName)) {
    return convertOrdinaryToTransfer(tx, {
      transactionId,
      transaction,
      budgetId,
      actorId,
      data,
      payeeName,
      linkTransactionId,
    });
  }

  return editOrdinaryTransaction(tx, {
    transactionId,
    transaction,
    budgetId,
    actorId,
    data,
    payeeName,
  });
}

/**
 * An edit to a split's parent (ADR 0016). Choosing a category collapses
 * the split: its lines (and Transfer counterparts) are deleted and it
 * becomes an ordinary transaction. Otherwise the amount stays what the
 * lines add up to, and a new date moves the lines with it.
 */
async function editSplitParent(
  tx: Tx,
  params: {
    transactionId: string;
    transaction: LoadedTransaction;
    budgetId: string;
    actorId: string;
    data: EditableFields;
    payeeName: string | undefined;
  },
): Promise<string[]> {
  const { transactionId, transaction, budgetId, actorId, data, payeeName } = params;
  if (payeeName !== undefined && parseTransferPayeeName(payeeName)) {
    throw new Error("A split can't be a Transfer. Put the Transfer on one of its lines instead.");
  }
  if (data.categoryId !== undefined) {
    const removed = await deleteSplitLines(tx, { budgetId, actorId, parentId: transactionId });
    return [...(await editOrdinaryTransaction(tx, params)), ...removed];
  }
  if (data.amount !== undefined && data.amount !== transaction.amount) {
    throw new Error("Change the split's lines to change its amount");
  }
  if (data.date) {
    await moveSplitLinesDate(tx, { budgetId, actorId, parentId: transactionId, date: data.date });
  }
  return editOrdinaryTransaction(tx, params);
}

// fallow-ignore-next-line complexity
async function editExistingTransfer(
  tx: Tx,
  {
    transactionId,
    transaction,
    budgetId,
    actorId,
    data,
    payeeName,
    confirmUnlink,
  }: {
    transactionId: string;
    transaction: LoadedTransaction & { transferTransactionId: string | null };
    budgetId: string;
    actorId: string;
    data: EditableFields;
    payeeName: string | undefined;
    confirmUnlink: boolean;
  },
): Promise<string[]> {
  const twinId = transaction.transferTransactionId!;
  const twin = await tx.transaction.findUniqueOrThrow({
    where: { id: twinId },
    select: {
      id: true,
      accountId: true,
      amount: true,
      date: true,
      categoryId: true,
      memo: true,
      payeeId: true,
      account: { select: { onBudget: true, name: true } },
    },
  });

  const row = {
    id: transactionId,
    accountId: transaction.accountId,
    amount: transaction.amount,
    date: transaction.date,
    categoryId: transaction.categoryId,
    memo: transaction.memo,
    transferTransactionId: twinId,
    account: { onBudget: transaction.account.onBudget },
  };
  const shared = {
    date: data.date,
    memo: data.memo,
    amount: data.amount,
    categoryId: data.categoryId,
  };

  if (payeeName === undefined) {
    return updateTransferPair(tx, {
      budgetId,
      actorId,
      row,
      twin,
      data: shared,
      newOtherAccount: null,
    });
  }

  const transferTarget = payeeName
    ? await resolveTransferTarget(tx, budgetId, transaction.accountId, payeeName)
    : null;
  const wantsTransfer = Boolean(parseTransferPayeeName(payeeName));

  if (wantsTransfer && !transferTarget) {
    throw new Error("Transfer account not found");
  }

  if (!wantsTransfer) {
    if (!confirmUnlink) {
      throw new Error(
        "Switching away from a transfer deletes the other account's row. Confirm to continue.",
      );
    }
    const twinAccountId = await unlinkTransferKeepingRow(tx, {
      budgetId,
      actorId,
      rowId: transactionId,
      twin,
    });
    if (data.categoryId !== undefined && data.categoryId !== transaction.categoryId) {
      await assertCategoryUsable(tx, data.categoryId, {
        budgetId,
        accountId: transaction.accountId,
      });
    }
    data.payeeId = payeeName
      ? await findOrCreatePayee(tx, budgetId, payeeName, actorId)
      : null;
    await auditedUpdate({
      tx,
      budgetId,
      entityType: "TRANSACTION",
      entityId: transactionId,
      actorId,
      before: {
        date: transaction.date,
        payeeId: transaction.payeeId,
        categoryId: transaction.categoryId,
        memo: transaction.memo,
        amount: transaction.amount,
        transferTransactionId: twin.id,
      },
      after: { ...data, transferTransactionId: null },
      apply: () =>
        tx.transaction.update({
          where: { id: transactionId },
          data,
        }),
    });
    if (data.amount !== undefined && data.amount !== transaction.amount) {
      await applyBalanceDelta(
        tx,
        transaction.accountId,
        data.amount - transaction.amount,
      );
    }
    return [transaction.accountId, twinAccountId];
  }

  return updateTransferPair(tx, {
    budgetId,
    actorId,
    row,
    twin,
    data: shared,
    newOtherAccount:
      transferTarget && transferTarget.id !== twin.accountId
        ? transferTarget
        : null,
  });
}

async function convertOrdinaryToTransfer(
  tx: Tx,
  {
    transactionId,
    transaction,
    budgetId,
    actorId,
    data,
    payeeName,
    linkTransactionId,
  }: {
    transactionId: string;
    transaction: LoadedTransaction;
    budgetId: string;
    actorId: string;
    data: EditableFields;
    payeeName: string;
    linkTransactionId: string | null;
  },
): Promise<string[]> {
  const transferTarget = await resolveTransferTarget(
    tx,
    budgetId,
    transaction.accountId,
    payeeName,
  );
  if (!transferTarget) {
    throw new Error("Transfer account not found");
  }

  await auditedDelete({
    tx,
    budgetId,
    entityType: "TRANSACTION",
    entityId: transactionId,
    actorId,
    before: {
      accountId: transaction.accountId,
      date: transaction.date,
      payeeId: transaction.payeeId,
      categoryId: transaction.categoryId,
      memo: transaction.memo,
      amount: transaction.amount,
    },
    apply: () => tx.transaction.delete({ where: { id: transactionId } }),
  });
  await applyBalanceDelta(tx, transaction.accountId, -transaction.amount);

  const amount = data.amount ?? transaction.amount;
  const date = data.date ?? transaction.date;
  const memo = data.memo !== undefined ? data.memo : transaction.memo;
  const categoryId =
    data.categoryId !== undefined ? data.categoryId : transaction.categoryId;
  if (categoryId) {
    await assertCategoryUsable(tx, categoryId, {
      budgetId,
      accountId: transaction.account.onBudget
        ? transaction.accountId
        : transferTarget.id,
    });
  }
  await createTransferPair(tx, {
    budgetId,
    actorId,
    fromAccountId: transaction.accountId,
    fromOnBudget: transaction.account.onBudget,
    other: transferTarget,
    date,
    amount,
    memo,
    categoryId,
    linkTransactionId,
  });
  return [transaction.accountId, transferTarget.id];
}

async function editOrdinaryTransaction(
  tx: Tx,
  {
    transactionId,
    transaction,
    budgetId,
    actorId,
    data,
    payeeName,
  }: {
    transactionId: string;
    transaction: LoadedTransaction;
    budgetId: string;
    actorId: string;
    data: EditableFields;
    payeeName: string | undefined;
  },
): Promise<string[]> {
  if (data.categoryId !== undefined && data.categoryId !== transaction.categoryId) {
    await assertCategoryUsable(tx, data.categoryId, {
      budgetId,
      accountId: transaction.accountId,
    });
  }
  if (payeeName !== undefined) {
    data.payeeId = payeeName
      ? await findOrCreatePayee(tx, budgetId, payeeName, actorId)
      : null;
  }

  await auditedUpdate({
    tx,
    budgetId,
    entityType: "TRANSACTION",
    entityId: transactionId,
    actorId,
    before: {
      date: transaction.date,
      payeeId: transaction.payeeId,
      categoryId: transaction.categoryId,
      memo: transaction.memo,
      amount: transaction.amount,
    },
    after: data,
    apply: () => tx.transaction.update({ where: { id: transactionId }, data }),
  });

  if (data.amount !== undefined && data.amount !== transaction.amount) {
    await applyBalanceDelta(
      tx,
      transaction.accountId,
      data.amount - transaction.amount,
    );
  }
  return [transaction.accountId];
}
