"use server";

import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentBudget } from "@/lib/budget";
import { getCurrentUser } from "@/lib/auth";
import {
  accessibleBudgetWhere,
  requireAccountAccess,
  requireBudgetAccess,
  requireTransactionAccess,
} from "@/lib/authorization";
import {
  auditedCreate,
  auditedDelete,
  auditedUpdate,
  diffFields,
  recordAuditEntries,
} from "@/lib/audit";
import { numberToMilliunits } from "@/lib/money";
import {
  ACCOUNT_TYPES,
  accountTypeChangeError,
  isDebtAccountType,
  type AccountType,
} from "@/lib/accountTypes";
import { applyBalanceDelta, applyBalanceDeltas, findOrCreatePayee } from "./ledger";
import {
  createTransferPair,
  deleteTransferPair,
  findTransferLinkCandidates,
  resolveTransferTarget,
} from "./transfers";
import { applyTransactionEdit } from "./applyTransactionEdit";
import { assertNotOwnedBySplit, assertNotSplitLine, deleteSplitLines, splitOwnershipSelect } from "./splitTransactions";
import { deleteSchedulesTouchingAccount } from "./scheduledEntry";
import { RECONCILIATION_ADJUSTMENT_PAYEE, STARTING_BALANCE_PAYEE } from "@/lib/payees";
import { assertCategoryUsable, readyToAssignCategoryId } from "@/lib/systemCategories";
import {
  ensurePaymentCategory,
  startingBalanceCategoryId,
  syncPaymentCategory,
} from "@/lib/paymentCategories";
import {
  ON_BUDGET_LOCKED_MESSAGE,
  ON_BUDGET_SCHEDULED_MESSAGE,
  parseTransferPayeeName,
  transferPayeeName,
} from "@/lib/transfers";

/**
 * The revalidatePath tail every account/transaction mutation below ends
 * with (#47) — consolidated so a new action can't forget one of the paths
 * a stale cache would otherwise leave behind. `accountIds` also
 * revalidates each account's own page; `budget` defaults to true since
 * most mutations here can move category balances too — the reconcile
 * actions (which only flip `cleared`, not `balance`) opt out.
 */
function revalidateAccountPaths(
  accountIds: string | string[] = [],
  { budget = true }: { budget?: boolean } = {},
): void {
  for (const id of Array.isArray(accountIds) ? accountIds : [accountIds]) {
    revalidatePath(`/accounts/${id}`);
  }
  revalidatePath("/accounts/all");
  revalidatePath("/accounts");
  if (budget) revalidatePath("/budget");
}

/**
 * Creates a new account, always seeding it with a Starting Balance
 * transaction (amount 0 by default, dated today) so the opening balance is
 * never just a bare number with no transaction behind it.
 *
 * Returns the new account's id so the caller can navigate to it (#195).
 * Validation errors still throw, before anything is written.
 */
export async function createAccount(
  formData: FormData,
): Promise<{ id: string }> {
  const name = String(formData.get("name") ?? "").trim();
  const typeInput = String(formData.get("type") ?? "CHECKING");
  const balanceInput = String(formData.get("balance") ?? "0");

  if (!name) {
    throw new Error("Account name is required");
  }

  const type = ACCOUNT_TYPES.includes(typeInput as AccountType)
    ? (typeInput as AccountType)
    : "CHECKING";

  const balance = numberToMilliunits(Number(balanceInput) || 0);
  const budget = await getCurrentBudget();
  const user = await getCurrentUser();
  // Cards and lines of credit default to on-budget (ADR 0010). Every other
  // type already did.
  const onBudget = true;

  const accountId = await prisma.$transaction(async (tx) => {
    const account = await auditedCreate({
      tx,
      budgetId: budget.id,
      entityType: "ACCOUNT",
      actorId: user.id,
      apply: () =>
        tx.account.create({
          data: { budgetId: budget.id, name, type, balance, onBudget },
        }),
      entityId: (a) => a.id,
      fields: () => ({ name, type, balance, onBudget }),
    });

    // The starting balance (even 0) is recorded as a real transaction (the
    // same "Starting Balance" convention YNAB itself uses) so the
    // account's transaction list always sums to its balance, and a new
    // account always has a row whose amount and date can be edited.
    const payeeId = await findOrCreatePayee(
      tx,
      budget.id,
      STARTING_BALANCE_PAYEE,
      user.id,
    );
    // An on-budget Starting Balance is Ready to Assign income (ADR 0008),
    // except a negative card balance, which stays uncategorized and outside
    // the budget (ADR 0010).
    const categoryId =
      isDebtAccountType(type) && balance < 0
        ? null
        : startingBalanceCategoryId(type, balance, await readyToAssignCategoryId(tx, budget.id));

    await auditedCreate({
      tx,
      budgetId: budget.id,
      entityType: "TRANSACTION",
      actorId: user.id,
      apply: () =>
        tx.transaction.create({
          data: {
            accountId: account.id,
            payeeId,
            categoryId,
            date: new Date(),
            amount: balance,
            memo: "Starting balance",
            cleared: "RECONCILED",
          },
        }),
      entityId: (t) => t.id,
      fields: (t) => ({
        accountId: account.id,
        payeeId,
        categoryId,
        date: t.date,
        amount: balance,
        memo: "Starting balance",
      }),
    });

    if (isDebtAccountType(type)) {
      await ensurePaymentCategory(tx, {
        budgetId: budget.id,
        actorId: user.id,
        account: { id: account.id, name, closed: false },
      });
    }

    return account.id;
  });

  revalidateAccountPaths();
  return { id: accountId };
}

/**
 * Creates a new transaction on an account (#34) - the manual counterpart to
 * createAccount's "Starting Balance" row. Same shape as the fields
 * updateTransaction accepts (date/payeeName/categoryId/memo/amount), but all
 * required up front since there's no existing row to fall back on, and it
 * always increments the owning account's cached `balance` by the full
 * entered amount rather than a before/after delta.
 */
export async function createTransaction(formData: FormData) {
  const accountId = String(formData.get("accountId") ?? "");
  if (!accountId) {
    throw new Error("accountId is required");
  }

  const dateInput = String(formData.get("date") ?? "");
  if (!dateInput) {
    throw new Error("Date is required");
  }

  const { user, budgetId } = await requireAccountAccess(accountId);

  const payeeName = String(formData.get("payeeName") ?? "").trim();
  const categoryId = String(formData.get("categoryId") ?? "") || null;
  const memo = String(formData.get("memo") ?? "").trim() || null;
  const amount = numberToMilliunits(Number(formData.get("amount")) || 0);
  const date = new Date(dateInput);
  const linkTransactionId = String(formData.get("linkTransactionId") ?? "") || null;

  const accountIds = await prisma.$transaction(async (tx) => {
    const account = await tx.account.findUniqueOrThrow({
      where: { id: accountId },
      select: { onBudget: true },
    });

    // ADR 0007: a "Transfer: <account>" payee choice creates (or links) the
    // paired row instead of writing an ordinary payee transaction.
    const transferTarget = payeeName
      ? await resolveTransferTarget(tx, budgetId, accountId, payeeName)
      : null;
    if (payeeName && parseTransferPayeeName(payeeName) && !transferTarget) {
      throw new Error("Transfer account not found");
    }

    if (transferTarget) {
      // Category goes on the on-budget side; assertCategoryUsable when that
      // side is this account, otherwise the helper still checks budget/system.
      if (categoryId) {
        const categoryAccountId = account.onBudget ? accountId : transferTarget.id;
        await assertCategoryUsable(tx, categoryId, {
          budgetId,
          accountId: categoryAccountId,
        });
      }
      await createTransferPair(tx, {
        budgetId,
        actorId: user.id,
        fromAccountId: accountId,
        fromOnBudget: account.onBudget,
        other: transferTarget,
        date,
        amount,
        memo,
        categoryId,
        linkTransactionId,
      });
      return [accountId, transferTarget.id];
    }

    await assertCategoryUsable(tx, categoryId, { budgetId, accountId });
    const payeeId = payeeName
      ? await findOrCreatePayee(tx, budgetId, payeeName, user.id)
      : null;

    await auditedCreate({
      tx,
      budgetId,
      entityType: "TRANSACTION",
      actorId: user.id,
      apply: () =>
        tx.transaction.create({
          data: { accountId, payeeId, categoryId, date, amount, memo },
        }),
      entityId: (transaction) => transaction.id,
      fields: () => ({ accountId, payeeId, categoryId, date, amount, memo }),
    });

    await applyBalanceDelta(tx, accountId, amount);
    return [accountId];
  });

  revalidateAccountPaths(accountIds);
}

/**
 * Unlinked opposite-amount rows in the other Transfer account that the
 * editor can offer to link instead of creating a duplicate twin (#138).
 */
export async function listTransferLinkCandidates(formData: FormData): Promise<
  { id: string; date: string; amount: number; memo: string | null }[]
> {
  const accountId = String(formData.get("accountId") ?? "");
  const otherAccountName = String(formData.get("otherAccountName") ?? "").trim();
  const dateInput = String(formData.get("date") ?? "");
  if (!accountId || !otherAccountName || !dateInput) {
    return [];
  }

  const { budgetId } = await requireAccountAccess(accountId);
  const amount = numberToMilliunits(Number(formData.get("amount")) || 0);
  const date = new Date(dateInput);

  return prisma.$transaction(async (tx) => {
    const other = await resolveTransferTarget(
      tx,
      budgetId,
      accountId,
      transferPayeeName(otherAccountName),
    );
    if (!other) return [];
    const rows = await findTransferLinkCandidates(tx, {
      otherAccountId: other.id,
      amount,
      date,
    });
    return rows.map((r) => ({
      id: r.id,
      date: r.date.toISOString().slice(0, 10),
      amount: r.amount,
      memo: r.memo,
    }));
  });
}

export type ImportRow = {
  date: string; // ISO "yyyy-mm-dd"
  payeeName: string;
  memo: string;
  amount: number; // dollars, sign included - same convention createTransaction's "amount" field uses
};

/**
 * Flags which rows of a File Import (#35) look like duplicates of
 * transactions already on the account - same date + amount + payee - so
 * the preview step can warn before anything is written. Advisory only:
 * returns one boolean per row (same order as `rows`), the caller decides
 * whether to still include a flagged row.
 *
 * Existing transactions are fetched once for the whole date range the
 * import covers, rather than one query per row, since a typical bank
 * export is tens to hundreds of rows.
 */
export async function checkImportDuplicates(
  formData: FormData,
): Promise<boolean[]> {
  const accountId = String(formData.get("accountId") ?? "");
  if (!accountId) {
    throw new Error("accountId is required");
  }
  await requireAccountAccess(accountId);

  const rows: ImportRow[] = JSON.parse(String(formData.get("rows") ?? "[]"));
  if (rows.length === 0) {
    return [];
  }

  const times = rows.map((r) => new Date(r.date).getTime());
  const existing = await prisma.transaction.findMany({
    where: {
      accountId,
      // A split's lines aren't rows of the statement; its parent is (ADR 0016).
      parentTransactionId: null,
      date: { gte: new Date(Math.min(...times)), lte: new Date(Math.max(...times)) },
    },
    select: { date: true, amount: true, payee: { select: { name: true } } },
  });

  const dupeKey = (date: string, amount: number, payeeName: string) =>
    `${date}|${amount}|${payeeName.trim().toLowerCase()}`;

  const existingKeys = new Set(
    existing.map((t) =>
      dupeKey(t.date.toISOString().slice(0, 10), t.amount, t.payee?.name ?? ""),
    ),
  );

  return rows.map((row) =>
    existingKeys.has(
      dupeKey(row.date, numberToMilliunits(row.amount), row.payeeName),
    ),
  );
}

/**
 * Bulk-creates transactions from a parsed, column-mapped import file (#35) -
 * the File Import counterpart to createTransaction's one-at-a-time entry.
 * Every row is created (reusing payees the same way createTransaction does)
 * and the account's cached `balance` is incremented once by the rows'
 * total, all inside one prisma.$transaction so a failure partway through a
 * large file can't leave the account half-imported.
 */
export async function importTransactions(formData: FormData) {
  const accountId = String(formData.get("accountId") ?? "");
  if (!accountId) {
    throw new Error("accountId is required");
  }

  const rows: ImportRow[] = JSON.parse(String(formData.get("rows") ?? "[]"));
  if (rows.length === 0) {
    return;
  }

  const { user, budgetId } = await requireAccountAccess(accountId);

  await prisma.$transaction(async (tx) => {
    // Payees repeat heavily within one import file (the same merchant over
    // many rows), so cache find-or-create results per name for the length
    // of this loop rather than hitting findOrCreatePayee - and the
    // database - once per row.
    const payeeIds = new Map<string, string>();
    let total = 0;
    const auditEntries = [];

    for (const row of rows) {
      const amount = numberToMilliunits(row.amount);
      const payeeName = row.payeeName.trim();
      const date = new Date(row.date);
      const memo = row.memo.trim() || null;

      let payeeId: string | null = null;
      if (payeeName) {
        const cacheKey = payeeName.toLowerCase();
        payeeId = payeeIds.get(cacheKey) ?? null;
        if (!payeeId) {
          payeeId = await findOrCreatePayee(tx, budgetId, payeeName, user.id);
          payeeIds.set(cacheKey, payeeId);
        }
      }

      const transaction = await tx.transaction.create({
        data: {
          accountId,
          payeeId,
          date,
          amount,
          memo,
        },
      });
      auditEntries.push({
        budgetId,
        entityType: "TRANSACTION" as const,
        entityId: transaction.id,
        action: "created",
        actorId: user.id,
        changes: diffFields({}, { accountId, payeeId, date, amount, memo }),
      });
      total += amount;
    }

    await recordAuditEntries(tx, auditEntries);
    await applyBalanceDelta(tx, accountId, total);
  });

  revalidateAccountPaths(accountId);
}

/**
 * Updates one or more fields of a transaction. Each editable cell in a
 * transaction table (single-account or all-accounts) commits
 * independently — only the fields present in `formData` are touched,
 * everything else is left as-is.
 *
 * `amount` (in dollars, sign included — Inflow commits it positive,
 * Outflow commits it negated) keeps the owning account's cached `balance`
 * in sync by the delta between the old and new amount.
 */
// fallow-ignore-next-line complexity
export async function updateTransaction(formData: FormData) {
  const transactionId = String(formData.get("transactionId") ?? "");
  if (!transactionId) {
    throw new Error("transactionId is required");
  }

  const transaction = await prisma.transaction.findUniqueOrThrow({
    where: { id: transactionId },
    select: {
      accountId: true,
      amount: true,
      date: true,
      payeeId: true,
      categoryId: true,
      memo: true,
      transferTransactionId: true,
      account: { select: { budgetId: true, onBudget: true } },
      ...splitOwnershipSelect,
      _count: { select: { splitLines: true } },
    },
  });
  const { user } = await requireBudgetAccess(transaction.account.budgetId);
  assertNotOwnedBySplit(transaction);
  const budgetId = transaction.account.budgetId;

  const data: {
    date?: Date;
    payeeId?: string | null;
    categoryId?: string | null;
    memo?: string | null;
    amount?: number;
  } = {};

  if (formData.has("date")) {
    const dateInput = String(formData.get("date") ?? "");
    if (!dateInput) {
      throw new Error("Date is required");
    }
    data.date = new Date(dateInput);
  }

  // Resolved inside the prisma.$transaction below (via findOrCreatePayee)
  // so the find-or-create and the transaction-row write it feeds commit
  // together as one unit - if the transaction.update fails, the payee it
  // just created isn't left behind orphaned. This doesn't by itself
  // prevent two concurrent requests from each creating a duplicate payee
  // for the same brand-new name (there's no unique constraint on
  // Payee(budgetId, name) to catch that under Postgres's default
  // Read Committed isolation) - that race predates this helper and is
  // unrelated to #47's balance-invariant consolidation.
  const payeeName = formData.has("payeeName")
    ? String(formData.get("payeeName") ?? "").trim()
    : undefined;

  if (formData.has("categoryId")) {
    data.categoryId = String(formData.get("categoryId") ?? "") || null;
  }

  if (formData.has("memo")) {
    data.memo = String(formData.get("memo") ?? "").trim() || null;
  }

  if (formData.has("amount")) {
    data.amount = numberToMilliunits(Number(formData.get("amount")) || 0);
  }

  if (payeeName === undefined && Object.keys(data).length === 0) {
    return;
  }

  const confirmUnlink = formData.get("confirmUnlinkTransfer") === "true";
  const linkTransactionId =
    String(formData.get("linkTransactionId") ?? "") || null;

  const accountIds = await prisma.$transaction((tx) =>
    applyTransactionEdit(tx, {
      transactionId,
      transaction,
      budgetId,
      actorId: user.id,
      data,
      payeeName,
      confirmUnlink,
      linkTransactionId,
    }),
  );

  revalidateAccountPaths(accountIds);
}

/**
 * Deletes a transaction outright and backs its amount out of the owning
 * account's cached `balance` — the inverse of the balance bookkeeping in
 * updateTransaction/createAccount.
 */
export async function deleteTransaction(formData: FormData) {
  const transactionId = String(formData.get("transactionId") ?? "");
  if (!transactionId) {
    throw new Error("transactionId is required");
  }

  const transaction = await prisma.transaction.findUniqueOrThrow({
    where: { id: transactionId },
    select: {
      accountId: true,
      amount: true,
      date: true,
      payeeId: true,
      categoryId: true,
      memo: true,
      transferTransactionId: true,
      account: { select: { budgetId: true } },
      ...splitOwnershipSelect,
      _count: { select: { splitLines: true } },
    },
  });
  const { user } = await requireBudgetAccess(transaction.account.budgetId);
  assertNotOwnedBySplit(transaction);

  const accountIds = await prisma.$transaction(async (tx) => {
    // ADR 0016: a split's lines (and their Transfer counterparts) go first.
    const splitAccountIds = transaction._count?.splitLines
      ? await deleteSplitLines(tx, {
          budgetId: transaction.account.budgetId,
          actorId: user.id,
          parentId: transactionId,
        })
      : [];
    if (transaction.transferTransactionId) {
      const twin = await tx.transaction.findUniqueOrThrow({
        where: { id: transaction.transferTransactionId },
        select: {
          id: true,
          accountId: true,
          amount: true,
          date: true,
          payeeId: true,
          categoryId: true,
          memo: true,
          transferTransactionId: true,
        },
      });
      return deleteTransferPair(tx, {
        budgetId: transaction.account.budgetId,
        actorId: user.id,
        row: { ...transaction, id: transactionId },
        twin,
      });
    }

    await auditedDelete({
      tx,
      budgetId: transaction.account.budgetId,
      entityType: "TRANSACTION",
      entityId: transactionId,
      actorId: user.id,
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
    return [transaction.accountId, ...splitAccountIds];
  });

  revalidateAccountPaths(accountIds);
}

/**
 * Deletes several transactions at once (#41) - the multi-select counterpart
 * to deleteTransaction, backing this action for the table's "Delete N
 * selected" bulk action. Transactions can span more than one account on the
 * /accounts/all view, so - unlike deleteTransaction, which only ever has one
 * owning account to adjust - balance deltas are summed per account first and
 * applied via applyBalanceDeltas, all inside the same prisma.$transaction as
 * the deletes.
 */
export async function deleteTransactions(formData: FormData) {
  const transactionIds: string[] = JSON.parse(
    String(formData.get("transactionIds") ?? "[]"),
  );
  if (transactionIds.length === 0) {
    return;
  }

  // Scoped to budgets this user can access as part of the query itself
  // (rather than fetched-then-checked) — a transactionId from a Budget
  // this user has no access to is silently excluded, the same way an
  // already-nonexistent id already was, rather than throwing and
  // revealing that *something* exists at that id.
  const user = await getCurrentUser();
  const transactions = await prisma.transaction.findMany({
    where: {
      id: { in: transactionIds },
      account: { budget: { deleted: false, ...accessibleBudgetWhere(user.id) } },
    },
    select: {
      id: true,
      accountId: true,
      amount: true,
      date: true,
      payeeId: true,
      categoryId: true,
      memo: true,
      transferTransactionId: true,
      account: { select: { budgetId: true } },
      ...splitOwnershipSelect,
      _count: { select: { splitLines: true } },
    },
  });
  transactions.forEach(assertNotOwnedBySplit);

  // Deleting either side of a Transfer deletes both (#138). Expand the
  // selection with any missing twins so we don't leave orphans, and
  // dedupe so selecting both sides of a pair only deletes once.
  const twinIds = transactions
    .map((t) => t.transferTransactionId)
    .filter((id): id is string => Boolean(id));
  const missingTwinIds = twinIds.filter(
    (id) => !transactions.some((t) => t.id === id),
  );
  const twins =
    missingTwinIds.length === 0
      ? []
      : await prisma.transaction.findMany({
          where: {
            id: { in: missingTwinIds },
            account: {
              budget: { deleted: false, ...accessibleBudgetWhere(user.id) },
            },
          },
          select: {
            id: true,
            accountId: true,
            amount: true,
            date: true,
            payeeId: true,
            categoryId: true,
            memo: true,
            transferTransactionId: true,
            account: { select: { budgetId: true } },
          },
        });

  const byId = new Map(
    [...transactions, ...twins].map((t) => [t.id, t] as const),
  );
  const toDelete = [...byId.values()];
  const authorizedIds = toDelete.map((t) => t.id);

  const deltaByAccount = new Map<string, number>();
  for (const t of toDelete) {
    deltaByAccount.set(
      t.accountId,
      (deltaByAccount.get(t.accountId) ?? 0) - t.amount,
    );
  }

  await prisma.$transaction(async (tx) => {
    // ADR 0016: a split's lines (and their Transfer counterparts) go first.
    for (const t of transactions.filter((row) => row._count?.splitLines)) {
      const others = await deleteSplitLines(tx, { budgetId: t.account.budgetId, actorId: user.id, parentId: t.id });
      for (const id of others) deltaByAccount.set(id, deltaByAccount.get(id) ?? 0);
    }
    // Clear self-links first so the bulk delete doesn't trip the FK.
    await tx.transaction.updateMany({
      where: { id: { in: authorizedIds } },
      data: { transferTransactionId: null },
    });
    await tx.transaction.deleteMany({ where: { id: { in: authorizedIds } } });
    await recordAuditEntries(
      tx,
      toDelete.map((t) => ({
        budgetId: t.account.budgetId,
        entityType: "TRANSACTION" as const,
        entityId: t.id,
        action: "deleted",
        actorId: user.id,
        changes: diffFields(
          {
            accountId: t.accountId,
            date: t.date,
            payeeId: t.payeeId,
            categoryId: t.categoryId,
            memo: t.memo,
            amount: t.amount,
            transferTransactionId: t.transferTransactionId,
          },
          {},
        ),
      })),
    );
    await applyBalanceDeltas(tx, deltaByAccount);
  });

  revalidateAccountPaths([...deltaByAccount.keys()]);
}

/**
 * Reconciles an account: every transaction on it whose `cleared` isn't
 * already `"RECONCILED"` is flipped to `"RECONCILED"` (#30).
 *
 * Without `statementAmount` the caller has confirmed the account's current
 * `balance` is correct, so there's only the cleared status to stamp.
 *
 * With `statementAmount` (milliunits) and the gap the user confirmed as
 * `expectedAdjustment`, a mismatch is squared up first (#242): a
 * Reconciliation Balance Adjustment row for `statementAmount - balance`,
 * already `RECONCILED`, categorized Inflow: Ready to Assign on an on-budget
 * account and left uncategorized off-budget (ADR 0008). The gap is
 * recomputed from the balance inside the transaction; if it no longer
 * equals `expectedAdjustment` (a row changed since the user looked), the
 * action throws and writes nothing rather than adjust by an amount the user
 * never saw.
 */
export async function reconcileAccount(formData: FormData) {
  const accountId = String(formData.get("accountId") ?? "");
  if (!accountId) {
    throw new Error("accountId is required");
  }
  const statementAmount = optionalMilliunitsField(formData, "statementAmount");
  const expectedAdjustment = optionalMilliunitsField(formData, "expectedAdjustment");
  if (statementAmount !== null && expectedAdjustment === null) {
    throw new Error("expectedAdjustment is required with statementAmount");
  }
  const { user, budgetId } = await requireAccountAccess(accountId);

  const adjusted = await prisma.$transaction(async (tx) => {
    let adjustment = 0;
    if (statementAmount !== null) {
      const account = await tx.account.findUniqueOrThrow({
        where: { id: accountId },
        select: { balance: true, onBudget: true },
      });
      adjustment = statementAmount - account.balance;
      if (adjustment !== expectedAdjustment) {
        throw new Error(
          "This account changed while you were reconciling. Review the gap and try again.",
        );
      }
      if (adjustment !== 0) {
        await createReconciliationAdjustment(tx, {
          budgetId,
          accountId,
          actorId: user.id,
          onBudget: account.onBudget,
          amount: adjustment,
        });
      }
    }

    const toReconcile = await tx.transaction.findMany({
      // Lines carry no cleared status of their own (ADR 0016).
      where: { accountId, parentTransactionId: null, cleared: { not: "RECONCILED" } },
      select: { id: true, cleared: true },
    });
    if (toReconcile.length === 0) return adjustment !== 0;

    await tx.transaction.updateMany({
      where: { id: { in: toReconcile.map((t) => t.id) } },
      data: { cleared: "RECONCILED" },
    });
    await recordAuditEntries(
      tx,
      toReconcile.map((t) => ({
        budgetId,
        entityType: "TRANSACTION" as const,
        entityId: t.id,
        action: "updated",
        actorId: user.id,
        changes: diffFields({ cleared: t.cleared }, { cleared: "RECONCILED" }),
      })),
    );
    return adjustment !== 0;
  });

  // An adjustment moves the balance (and Ready to Assign, on-budget); a
  // plain reconcile only flips `cleared`.
  revalidateAccountPaths(accountId, { budget: adjusted });
}

/** Parses an optional milliunits form field; `null` when absent or blank. */
function optionalMilliunitsField(formData: FormData, name: string): number | null {
  const raw = formData.get(name);
  if (raw === null || String(raw).trim() === "") return null;
  const value = Number(raw);
  if (!Number.isSafeInteger(value)) {
    throw new Error(`${name} must be a whole number of milliunits`);
  }
  return value;
}

/**
 * Writes reconcileAccount's balance adjustment row (#242): already
 * `RECONCILED`, since it's what makes the account match the statement.
 */
async function createReconciliationAdjustment(
  tx: Prisma.TransactionClient,
  {
    budgetId,
    accountId,
    actorId,
    onBudget,
    amount,
  }: { budgetId: string; accountId: string; actorId: string; onBudget: boolean; amount: number },
): Promise<void> {
  const payeeId = await findOrCreatePayee(tx, budgetId, RECONCILIATION_ADJUSTMENT_PAYEE, actorId);
  const categoryId = onBudget ? await readyToAssignCategoryId(tx, budgetId) : null;
  const date = new Date();
  const memo = "Reconciliation balance adjustment";
  const cleared = "RECONCILED" as const;

  await auditedCreate({
    tx,
    budgetId,
    entityType: "TRANSACTION",
    actorId,
    apply: () =>
      tx.transaction.create({
        data: { accountId, payeeId, categoryId, date, amount, memo, cleared },
      }),
    entityId: (transaction) => transaction.id,
    fields: () => ({ accountId, payeeId, categoryId, date, amount, memo, cleared }),
  });
  await applyBalanceDelta(tx, accountId, amount);
}

/**
 * Marks a single transaction `"RECONCILED"` - the per-row counterpart to
 * reconcileAccount's bulk flip, for a transaction the user wants to lock
 * in one at a time rather than reconciling the whole account.
 */
export async function reconcileTransaction(formData: FormData) {
  const transactionId = String(formData.get("transactionId") ?? "");
  if (!transactionId) {
    throw new Error("transactionId is required");
  }

  const { user, budgetId } = await requireTransactionAccess(transactionId);
  const transaction = await prisma.transaction.findUniqueOrThrow({
    where: { id: transactionId },
    select: { accountId: true, cleared: true, parentTransactionId: true },
  });
  assertNotSplitLine(transaction);

  await prisma.$transaction((tx) =>
    auditedUpdate({
      tx,
      budgetId,
      entityType: "TRANSACTION",
      entityId: transactionId,
      actorId: user.id,
      before: { cleared: transaction.cleared },
      after: { cleared: "RECONCILED" },
      apply: () =>
        tx.transaction.update({
          where: { id: transactionId },
          data: { cleared: "RECONCILED" },
        }),
    }),
  );

  revalidateAccountPaths(transaction.accountId, { budget: false });
}

/**
 * Reverts a single transaction from `"RECONCILED"` back to `"CLEARED"` -
 * the per-row undo for reconcileAccount's bulk flip. Landing on `CLEARED`
 * rather than `UNCLEARED` mirrors YNAB: un-reconciling just unlocks the
 * transaction again, it doesn't forget that it was already matched
 * against the bank.
 */
export async function unreconcileTransaction(formData: FormData) {
  const transactionId = String(formData.get("transactionId") ?? "");
  if (!transactionId) {
    throw new Error("transactionId is required");
  }

  const { user, budgetId } = await requireTransactionAccess(transactionId);
  const transaction = await prisma.transaction.findUniqueOrThrow({
    where: { id: transactionId },
    select: { accountId: true, cleared: true, parentTransactionId: true },
  });
  assertNotSplitLine(transaction);

  await prisma.$transaction((tx) =>
    auditedUpdate({
      tx,
      budgetId,
      entityType: "TRANSACTION",
      entityId: transactionId,
      actorId: user.id,
      before: { cleared: transaction.cleared },
      after: { cleared: "CLEARED" },
      apply: () =>
        tx.transaction.update({
          where: { id: transactionId },
          data: { cleared: "CLEARED" },
        }),
    }),
  );

  revalidateAccountPaths(transaction.accountId, { budget: false });
}

/**
 * Updates one or more metadata fields of an account (name, type, on-budget,
 * closed) — each editable cell on the Accounts page commits independently,
 * same pattern as updateTransaction. Balance isn't editable here: it's
 * derived from the account's transactions (see createAccount's Starting
 * Balance transaction), not a bare field to overwrite.
 */
// fallow-ignore-next-line complexity
/** Schedules from the account and Transfer schedules into it (#243). */
function countSchedulesTouching(accountId: string): Promise<number> {
  return prisma.scheduledTransaction.count({
    where: { OR: [{ accountId }, { transferAccountId: accountId }] },
  });
}

/**
 * ADR 0007 / ADR 0010: onBudget and type lock once the Account has any
 * transaction (a Starting Balance counts). Close it and open a new one.
 * onBudget also locks while schedules touch it (#243 / ADR 0015).
 */
async function assertAccountLocksAllow(
  accountId: string,
  before: { type: AccountType; onBudget: boolean },
  data: { type?: AccountType; onBudget?: boolean },
) {
  const newType = data.type !== before.type ? data.type : undefined;
  const flipsOnBudget = data.onBudget !== undefined && data.onBudget !== before.onBudget;
  if (!flipsOnBudget && !newType) return;
  const hasTransactions = (await prisma.transaction.count({ where: { accountId } })) > 0;
  if (flipsOnBudget) await assertOnBudgetUnlocked(accountId, hasTransactions);
  const typeLocked = newType && accountTypeChangeError(hasTransactions, newType, before.type);
  if (typeLocked) throw new Error(typeLocked);
}

async function assertOnBudgetUnlocked(accountId: string, hasTransactions: boolean) {
  if (hasTransactions) throw new Error(ON_BUDGET_LOCKED_MESSAGE);
  if ((await countSchedulesTouching(accountId)) > 0) {
    throw new Error(ON_BUDGET_SCHEDULED_MESSAGE);
  }
}

export async function updateAccount(formData: FormData) {
  const accountId = String(formData.get("accountId") ?? "");
  if (!accountId) {
    throw new Error("accountId is required");
  }
  const { user, budgetId } = await requireAccountAccess(accountId);

  const data: {
    name?: string;
    type?: AccountType;
    onBudget?: boolean;
    closed?: boolean;
  } = {};

  if (formData.has("name")) {
    const name = String(formData.get("name") ?? "").trim();
    if (!name) {
      throw new Error("Account name is required");
    }
    data.name = name;
  }

  if (formData.has("type")) {
    const typeInput = String(formData.get("type") ?? "");
    if (!ACCOUNT_TYPES.includes(typeInput as AccountType)) {
      throw new Error("Invalid account type");
    }
    data.type = typeInput as AccountType;
  }

  if (formData.has("onBudget")) {
    data.onBudget = formData.get("onBudget") === "true";
  }

  if (formData.has("closed")) {
    data.closed = formData.get("closed") === "true";
  }

  if (Object.keys(data).length === 0) {
    return;
  }

  const before = await prisma.account.findUniqueOrThrow({
    where: { id: accountId },
    select: { name: true, type: true, onBudget: true, closed: true },
  });

  await assertAccountLocksAllow(accountId, before, data);
  const after = { ...before, ...data };

  await prisma.$transaction(async (tx) => {
    await auditedUpdate({
      tx,
      budgetId,
      entityType: "ACCOUNT",
      entityId: accountId,
      actorId: user.id,
      before,
      after,
      apply: () => tx.account.update({ where: { id: accountId }, data }),
    });
    await syncPaymentCategory(tx, { budgetId, actorId: user.id, accountId, before, after });
    // #243 / ADR 0015: a closed account gets nothing entered into it.
    if (after.closed && !before.closed) {
      await deleteSchedulesTouchingAccount(tx, { budgetId, actorId: user.id, accountId });
    }
  });

  revalidateAccountPaths(accountId);
}
