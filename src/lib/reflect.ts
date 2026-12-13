import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { addMonths } from "@/lib/budgetMonth";
import { STARTING_BALANCE_PAYEE } from "@/lib/payees";
import { REFLECT_UNCATEGORIZED, monthsInRange, type ReflectFilters } from "@/lib/reflectFilters";
import { buildSpendingReport, type SpendingReport } from "@/lib/spendingReport";
import { buildIncomeExpenseReport, type IncomeExpenseReport } from "@/lib/incomeExpenseReport";
import { buildNetWorthReport, type NetWorthReport } from "@/lib/netWorthReport";
import { buildAgeOfMoneyReport, type AgeOfMoneyReport } from "@/lib/ageOfMoney";

/**
 * Read-only loaders for the Reflect reports (#246). Nothing here writes;
 * every figure is derived from transactions at read time.
 */

export type ReflectOptions = {
  accounts: { id: string; name: string; closed: boolean }[];
  categoryGroups: { id: string; name: string; categories: { id: string; name: string }[] }[];
};

/**
 * What the filter bar offers: the budget's on-budget accounts (closed ones
 * too, since their history is still in range) and its regular categories.
 * Net Worth also offers off-budget accounts (`includeOffBudget`), which
 * the other reports never count. System categories (Inflow: Ready to
 * Assign, ADR 0008) and Payment Categories (ADR 0010) are never spending,
 * so they aren't offered.
 */
export async function getReflectOptions(
  budgetId: string,
  { includeOffBudget = false }: { includeOffBudget?: boolean } = {},
): Promise<ReflectOptions> {
  const [accounts, groups] = await Promise.all([
    prisma.account.findMany({
      where: { budgetId, ...(includeOffBudget ? {} : { onBudget: true }) },
      orderBy: [{ closed: "asc" }, { name: "asc" }],
      select: { id: true, name: true, closed: true },
    }),
    prisma.categoryGroup.findMany({
      where: { budgetId, systemKind: null },
      orderBy: { sortOrder: "asc" },
      select: {
        id: true,
        name: true,
        categories: {
          where: { systemKind: null, paymentForAccountId: null },
          orderBy: { sortOrder: "asc" },
          select: { id: true, name: true },
        },
      },
    }),
  ]);
  return { accounts, categoryGroups: groups.filter((g) => g.categories.length > 0) };
}

/** A regular category: not a system category and not a Payment Category. */
const REGULAR_CATEGORY = { systemKind: null, paymentForAccountId: null } satisfies Prisma.CategoryWhereInput;

/** Not a Starting Balance: an account's opening money is neither earned nor spent. */
const NOT_STARTING_BALANCE = {
  OR: [{ payeeId: null }, { payee: { name: { not: STARTING_BALANCE_PAYEE } } }],
} satisfies Prisma.TransactionWhereInput;

/**
 * An Uncategorized row that is spending: money out only, because an
 * uncategorized inflow is almost always income that hasn't been assigned to
 * Ready to Assign yet (an imported salary, say) and would otherwise show as
 * a large negative spend. Also not either side of a Transfer (ADR 0007),
 * not a Starting Balance, which is the account's opening money
 * rather than anything spent, and not a split's parent, whose lines already
 * count in their own categories (ADR 0016). An uncategorized line still
 * counts here.
 */
const UNCATEGORIZED_SPENDING = {
  categoryId: null,
  amount: { lt: 0 },
  transferTransactionId: null,
  splitLines: { none: {} },
  ...NOT_STARTING_BALANCE,
} satisfies Prisma.TransactionWhereInput;

/** On-budget accounts (or the picked ones) and the filters' month range. */
function accountAndRange(budgetId: string, filters: ReflectFilters): Prisma.TransactionWhereInput {
  return {
    account: {
      budgetId,
      onBudget: true,
      ...(filters.accountIds.length > 0 ? { id: { in: filters.accountIds } } : {}),
    },
    date: { gte: filters.from, lt: addMonths(filters.to, 1) },
  };
}

/**
 * The `where` for Spending (#246): on-budget transactions in the month
 * range, in a regular category or Uncategorized (as above). Off-budget
 * accounts never count. An on↔on Transfer has no category, so it's
 * excluded; an on↔off Transfer's on-budget side is categorized and counts
 * like any outflow (ADR 0007). Income (Inflow: Ready to Assign) is left out
 * by the regular-category condition.
 */
export function spendingWhere(budgetId: string, filters: ReflectFilters): Prisma.TransactionWhereInput {
  const picked = new Set(filters.categoryIds);
  const categoryIds = [...picked].filter((id) => id !== REFLECT_UNCATEGORIZED);
  const everyCategory = picked.size === 0;

  const kinds: Prisma.TransactionWhereInput[] = [];
  if (everyCategory || categoryIds.length > 0) {
    kinds.push({
      category: everyCategory ? REGULAR_CATEGORY : { ...REGULAR_CATEGORY, id: { in: categoryIds } },
    });
  }
  if (everyCategory || picked.has(REFLECT_UNCATEGORIZED)) kinds.push(UNCATEGORIZED_SPENDING);

  return { ...accountAndRange(budgetId, filters), OR: kinds };
}

export async function loadSpendingReport(budgetId: string, filters: ReflectFilters): Promise<SpendingReport> {
  const [rows, categories] = await Promise.all([
    prisma.transaction.findMany({
      where: spendingWhere(budgetId, filters),
      select: { categoryId: true, date: true, amount: true },
    }),
    prisma.category.findMany({
      where: { ...REGULAR_CATEGORY, categoryGroup: { budgetId } },
      select: { id: true, name: true, categoryGroup: { select: { id: true, name: true } } },
    }),
  ]);
  return buildSpendingReport({
    rows,
    categories: categories.map((c) => ({
      id: c.id,
      name: c.name,
      groupId: c.categoryGroup.id,
      groupName: c.categoryGroup.name,
    })),
    months: monthsInRange(filters.from, filters.to),
  });
}

/**
 * The `where` for Income (#246): on-budget money in, in the month range.
 * That's anything assigned to Inflow: Ready to Assign (ADR 0008), which
 * includes an off-budget account's Transfer in (ADR 0007), plus
 * uncategorized money in that isn't a Transfer or a split's parent
 * (ADR 0016): the same imported salary that Spending leaves out. Starting
 * Balances are left out. Income follows the account filter but not the
 * category filter, which picks spending categories.
 */
export function incomeWhere(budgetId: string, filters: ReflectFilters): Prisma.TransactionWhereInput {
  return {
    ...accountAndRange(budgetId, filters),
    AND: [
      {
        OR: [
          { category: { systemKind: "READY_TO_ASSIGN" } },
          { categoryId: null, amount: { gt: 0 }, transferTransactionId: null, splitLines: { none: {} } },
        ],
      },
      NOT_STARTING_BALANCE,
    ],
  };
}

export async function loadIncomeExpenseReport(budgetId: string, filters: ReflectFilters): Promise<IncomeExpenseReport> {
  const [incomeRows, expenses] = await Promise.all([
    prisma.transaction.findMany({
      where: incomeWhere(budgetId, filters),
      select: {
        date: true,
        amount: true,
        payee: { select: { name: true } },
        // A split line has no payee of its own; it's paid by its parent's (ADR 0016).
        parentTransaction: { select: { payee: { select: { name: true } } } },
        // An off-budget to on-budget Transfer has no payee (ADR 0007); name
        // it by the account the money came from.
        transferTransaction: { select: { account: { select: { name: true } } } },
      },
    }),
    loadSpendingReport(budgetId, filters),
  ]);
  return buildIncomeExpenseReport({
    incomeRows: incomeRows.map((row) => ({
      payeeName:
        row.payee?.name ??
        row.parentTransaction?.payee?.name ??
        (row.transferTransaction ? `Transfer from ${row.transferTransaction.account.name}` : null),
      date: row.date,
      amount: row.amount,
    })),
    expenses,
  });
}

/**
 * Net Worth (#246): every account in the budget, on-budget or off, closed
 * ones too, or just the picked accounts. A balance is what's moved through
 * the account: each transaction that isn't a split line (ADR 0016: only
 * the parent moves `Account.balance`). The category filter doesn't apply.
 */
export async function loadNetWorthReport(budgetId: string, filters: ReflectFilters): Promise<NetWorthReport> {
  const accountWhere: Prisma.AccountWhereInput = {
    budgetId,
    ...(filters.accountIds.length > 0 ? { id: { in: filters.accountIds } } : {}),
  };
  const end = addMonths(filters.to, 1);
  const [accounts, opening, rows] = await Promise.all([
    prisma.account.findMany({
      where: accountWhere,
      select: { id: true, name: true, onBudget: true, closed: true },
    }),
    prisma.transaction.groupBy({
      by: ["accountId"],
      where: { account: accountWhere, parentTransactionId: null, date: { lt: filters.from } },
      _sum: { amount: true },
    }),
    prisma.transaction.findMany({
      where: { account: accountWhere, parentTransactionId: null, date: { gte: filters.from, lt: end } },
      select: { accountId: true, date: true, amount: true },
    }),
  ]);
  return buildNetWorthReport({
    months: monthsInRange(filters.from, filters.to),
    accounts,
    openingByAccount: new Map(opening.map((o) => [o.accountId, o._sum.amount ?? 0])),
    rows,
  });
}

/**
 * A cash account for Age of Money: on the budget and not a Credit Card or
 * Line of Credit. A card purchase spends no cash until the card is paid,
 * so card accounts are left out and the payment (a Transfer from a cash
 * account) is the outflow instead (ADR 0010).
 */
const CASH_ACCOUNT = {
  onBudget: true,
  type: { notIn: ["CREDIT_CARD", "LINE_OF_CREDIT"] },
} satisfies Prisma.AccountWhereInput;

/**
 * The `where` for Age of Money (#246): every flow through the budget's
 * cash accounts up to the end of the range, earlier months too, since the
 * money spent in the range may have come in long before it. Starting
 * Balances are left out, as is a Transfer between two cash accounts,
 * which moves money without spending it (ADR 0007); a Transfer to a card,
 * a loan or a tracking account counts as money out, and one from a
 * tracking account as money in. Only parents count, not split lines
 * (ADR 0016). Age of Money covers the whole budget, so the account and
 * category filters don't apply.
 */
function ageOfMoneyWhere(budgetId: string, filters: ReflectFilters): Prisma.TransactionWhereInput {
  return {
    account: { budgetId, ...CASH_ACCOUNT },
    parentTransactionId: null,
    date: { lt: addMonths(filters.to, 1) },
    AND: [
      NOT_STARTING_BALANCE,
      {
        OR: [
          { transferTransactionId: null },
          {
            transferTransaction: {
              account: { OR: [{ onBudget: false }, { type: { in: ["CREDIT_CARD", "LINE_OF_CREDIT"] } }] },
            },
          },
        ],
      },
    ],
  };
}

export async function loadAgeOfMoneyReport(budgetId: string, filters: ReflectFilters): Promise<AgeOfMoneyReport> {
  const flows = await prisma.transaction.findMany({
    where: ageOfMoneyWhere(budgetId, filters),
    orderBy: [{ date: "asc" }, { createdAt: "asc" }],
    select: { date: true, amount: true },
  });
  return buildAgeOfMoneyReport({ months: monthsInRange(filters.from, filters.to), flows });
}
