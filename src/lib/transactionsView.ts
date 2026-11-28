import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { STARTING_BALANCE_PAYEE } from "@/lib/payees";
import { transferPayeeName } from "@/lib/transfers";
import {
  transactionFiltersWhere,
  type TransactionFilters,
} from "@/lib/transactionFilters";
import type { TransactionInput } from "@/components/TransactionsTable";

const transferInclude = {
  transferTransaction: {
    select: { account: { select: { name: true } } },
  },
} as const;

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
  const filterWhere = transactionFiltersWhere(filters);

  if (accountId) {
    const baseWhere: Prisma.TransactionWhereInput = { accountId };
    const [rows, totalCount] = await Promise.all([
      prisma.transaction.findMany({
        where: { ...baseWhere, ...filterWhere },
        orderBy: { date: "desc" },
        include: { payee: true, category: true, ...transferInclude },
      }),
      prisma.transaction.count({ where: baseWhere }),
    ]);
    return { transactions: rows.map(toTransactionInput), totalCount };
  }

  // Starting-balance transactions (see createAccount) only make sense in
  // the context of the single account they seed - across "All Accounts"
  // they'd read as a stray, uncategorizable payee with no real activity
  // behind it, so they're excluded from both the filtered list and the
  // unfiltered total below.
  const baseWhere: Prisma.TransactionWhereInput = {
    account: { budgetId },
    NOT: { payee: { name: STARTING_BALANCE_PAYEE } },
  };
  const [rows, totalCount] = await Promise.all([
    prisma.transaction.findMany({
      where: { ...baseWhere, ...filterWhere },
      orderBy: { date: "desc" },
      include: {
        payee: true,
        category: true,
        account: { select: { name: true, onBudget: true } },
        ...transferInclude,
      },
    }),
    prisma.transaction.count({ where: baseWhere }),
  ]);
  return { transactions: rows.map(toTransactionInput), totalCount };
}

function toTransactionInput(t: {
  id: string;
  date: Date;
  payee: { name: string } | null;
  categoryId: string | null;
  memo: string | null;
  amount: number;
  cleared: TransactionInput["cleared"];
  transferTransactionId: string | null;
  transferTransaction: { account: { name: string } } | null;
  account?: { name: string; onBudget?: boolean };
}): TransactionInput {
  const transferOther =
    t.transferTransaction?.account.name ?? null;
  return {
    id: t.id,
    date: t.date,
    // ADR 0007: payeeId is null on Transfers; the UI label comes from the link.
    payee: transferOther
      ? { name: transferPayeeName(transferOther) }
      : t.payee,
    categoryId: t.categoryId,
    memo: t.memo,
    amount: t.amount,
    cleared: t.cleared,
    transferTransactionId: t.transferTransactionId,
    transferOtherAccountName: transferOther,
    account: t.account,
  };
}
