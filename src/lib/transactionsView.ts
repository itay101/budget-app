import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { STARTING_BALANCE_PAYEE } from "@/lib/payees";
import { transferPayeeName } from "@/lib/transfers";
import {
  transactionFiltersWhere,
  UNCATEGORIZED,
  type TransactionFilters,
} from "@/lib/transactionFilters";
import type { TransactionInput } from "@/components/TransactionsTable";

const transferInclude = {
  transferTransaction: {
    // parentTransactionId: the twin is a split line (ADR 0016), so this row
    // is managed from that split.
    select: { parentTransactionId: true, account: { select: { name: true } } },
  },
} as const;

/** #244 / ADR 0016: a split's lines, and for a line row its parent's payee
 * and flag (lines have neither of their own). */
const splitInclude = {
  splitLines: {
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      categoryId: true,
      memo: true,
      amount: true,
      transferTransaction: { select: { account: { select: { id: true, name: true } } } },
    },
  },
  parentTransaction: { select: { payee: { select: { name: true } }, flag: true } },
} as const;

/**
 * Which rows of a split the list shows (ADR 0016). Normally only
 * top-level rows, so a split is one row. Under a category filter, the
 * matching lines are listed as their own rows instead, so the list adds
 * up to that category's Activity, and a split parent (no category of its
 * own) never shows as Uncategorized.
 */
export function splitScopeWhere(filters: TransactionFilters): Prisma.TransactionWhereInput {
  if (!filters.category) return { parentTransactionId: null };
  return filters.category === UNCATEGORIZED ? { splitLines: { none: {} } } : {};
}

/**
 * The query seam shared by accounts/[id]/page.tsx and accounts/all/page.tsx
 * (#97): one parameterized `transaction.findMany`/`count` pair instead of
 * each page independently building its own, which had already drifted once
 * (accounts/all excludes each account's starting-balance transaction,
 * accounts/[id] didn't). `accountId` picks which branch runs - present for
 * a single account, absent for the whole budget's "All Accounts" view.
 *
 * `totalCount` intentionally does NOT include `filters` - it's the
 * unfiltered count for the "Showing X of Y" summary, matching both pages'
 * prior behavior.
 */
export async function loadTransactionsView({
  budgetId,
  accountId,
  filters,
}: {
  budgetId: string;
  accountId?: string;
  filters: TransactionFilters;
}): Promise<{ transactions: TransactionInput[]; totalCount: number }> {
  const filterWhere = { ...transactionFiltersWhere(filters), ...splitScopeWhere(filters) };

  if (accountId) {
    const baseWhere: Prisma.TransactionWhereInput = { accountId };
    const [rows, totalCount] = await Promise.all([
      prisma.transaction.findMany({
        where: { ...baseWhere, ...filterWhere },
        orderBy: { date: "desc" },
        include: { payee: true, category: true, ...transferInclude, ...splitInclude },
      }),
      prisma.transaction.count({ where: { ...baseWhere, parentTransactionId: null } }),
    ]);
    return { transactions: rows.map(toTransactionInput), totalCount };
  }

  // Starting-balance transactions (see createAccount) only make sense in
  // the context of the single account they seed - across "All Accounts"
  // they'd read as a stray, uncategorizable payee with no real activity
  // behind it, so they're excluded from both the filtered list and the
  // unfiltered total below. The Uncategorized row's count uses the same
  // where (allAccountsTransactionWhere) so "N need a category" matches.
  const baseWhere = allAccountsTransactionWhere(budgetId);
  const [rows, totalCount] = await Promise.all([
    prisma.transaction.findMany({
      where: { ...baseWhere, ...filterWhere },
      orderBy: { date: "desc" },
      include: {
        payee: true,
        category: true,
        account: { select: { name: true, onBudget: true } },
        ...transferInclude,
        ...splitInclude,
      },
    }),
    prisma.transaction.count({ where: { ...baseWhere, parentTransactionId: null } }),
  ]);
  return { transactions: rows.map(toTransactionInput), totalCount };
}

type SplitLineRow = {
  id: string;
  categoryId: string | null;
  memo: string | null;
  amount: number;
  transferTransaction: { account: { id: string; name: string } } | null;
};

function toTransactionInput(t: {
  id: string;
  date: Date;
  payee: { name: string } | null;
  categoryId: string | null;
  memo: string | null;
  amount: number;
  cleared: TransactionInput["cleared"];
  transferTransactionId: string | null;
  transferTransaction: { parentTransactionId?: string | null; account: { name: string } } | null;
  account?: { name: string; onBudget?: boolean };
  flag?: TransactionInput["flag"];
  parentTransactionId?: string | null;
  parentTransaction?: { payee: { name: string } | null; flag: TransactionInput["flag"] } | null;
  splitLines?: SplitLineRow[];
  approved: boolean;
  matchedAt: Date | null;
  importedDate: Date | null;
  importedPayeeName: string | null;
}): TransactionInput {
  const transferOther =
    t.transferTransaction?.account.name ?? null;
  return {
    id: t.id,
    date: t.date,
    // ADR 0007: payeeId is null on Transfers; the UI label comes from the link.
    // A split line has no payee; it shows its parent's (ADR 0016).
    payee: transferOther
      ? { name: transferPayeeName(transferOther) }
      : (t.parentTransaction?.payee ?? t.payee),
    categoryId: t.categoryId,
    memo: t.memo,
    amount: t.amount,
    cleared: t.cleared,
    transferTransactionId: t.transferTransactionId,
    transferOtherAccountName: transferOther,
    account: t.account,
    // #245: each row carries its own flag (a Transfer's twin has its own).
    flag: t.parentTransaction ? t.parentTransaction.flag : t.flag,
    // #272 / ADR 0019: the approve queue. A split line is reviewed with
    // its parent, so a line listed on its own always reads approved.
    approved: t.parentTransactionId ? true : t.approved,
    matched: t.matchedAt !== null,
    importedDate: t.importedDate,
    importedPayeeName: t.importedPayeeName,
    ...splitFields(t),
  };
}

/** The split-related fields of a row (#244 / ADR 0016), present only when
 * the row is a split, a line of one, or a split Transfer's counterpart. */
function splitFields(t: {
  transferTransaction: { parentTransactionId?: string | null; account: { name: string } } | null;
  parentTransactionId?: string | null;
  splitLines?: SplitLineRow[];
}): Pick<TransactionInput, "splitLines" | "splitParentId" | "splitCounterpartAccountName"> {
  if (t.parentTransactionId) return { splitParentId: t.parentTransactionId };
  if (t.transferTransaction?.parentTransactionId) {
    return { splitCounterpartAccountName: t.transferTransaction.account.name };
  }
  if (!t.splitLines?.length) return {};
  return {
    splitLines: t.splitLines.map((line) => ({
      id: line.id,
      categoryId: line.categoryId,
      memo: line.memo,
      amount: line.amount,
      transferAccountId: line.transferTransaction?.account.id ?? null,
      transferAccountName: line.transferTransaction?.account.name ?? null,
    })),
  };
}

/**
 * Every transaction in the budget, without starting-balance rows. Shared
 * by the all-accounts list and the Uncategorized row's "N need a category"
 * count (#225), so the two can't drift.
 */
export function allAccountsTransactionWhere(budgetId: string): Prisma.TransactionWhereInput {
  return {
    account: { budgetId },
    NOT: { payee: { name: STARTING_BALANCE_PAYEE } },
  };
}
