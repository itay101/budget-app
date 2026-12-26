/**
 * Loading a plan's data for the REST API (#278, ADR 0022). Every query is
 * scoped to a Budget the caller already passed `resolvePlan` for, and the
 * figures come from the same helpers the budget page uses
 * (getBudgetMonthRows, getBudgetMonthRange), so the two can't drift.
 */
import type { Budget, FlagColor, Prisma, User } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { accessibleBudgetWhere, requireBudgetAccess } from "@/lib/authorization";
import { OLDEST_ACTIVE_FIRST, getBudgetMonthRange, getBudgetMonthRows } from "@/lib/budget";
import { addMonths, isInRange } from "@/lib/budgetMonth";
import { UserError } from "@/lib/userError";
import { notFound } from "@/lib/api/errors";
import { parseApiMonth, parseTransactionListParams, type TransactionListParams } from "@/lib/api/params";
import {
  DATE_FORMAT,
  currencyFormat,
  isoMonth,
  toApiAccount,
  toApiCategory,
  toApiMonthSummary,
  toApiPayee,
  toApiScheduledTransaction,
  toApiTransaction,
  toScheduledTransactionSummary,
  toTransactionSummary,
  type ApiCategoryFigures,
  type FlagNames,
} from "@/lib/api/ynabShape";

/** YNAB's `last-used` and `default` ids: the User's default Budget (#189),
 * else their oldest one. The app keeps no last used budget per client. */
const PLAN_ALIASES = new Set(["last-used", "default"]);

async function defaultPlanFor(user: User): Promise<Budget | null> {
  const where = { deleted: false, ...accessibleBudgetWhere(user.id) };
  if (user.defaultBudgetId) {
    const preferred = await prisma.budget.findFirst({ where: { id: user.defaultBudgetId, ...where } });
    if (preferred) return preferred;
  }
  return prisma.budget.findFirst({ where, orderBy: OLDEST_ACTIVE_FIRST });
}

/** The Budget a `{plan_id}` names, if the caller can open it; 404 if not,
 * the same answer whether it doesn't exist or isn't theirs. */
export async function resolvePlan(user: User, planId: string): Promise<Budget> {
  if (PLAN_ALIASES.has(planId)) {
    const budget = await defaultPlanFor(user);
    if (!budget) throw notFound();
    return budget;
  }
  try {
    return (await requireBudgetAccess(planId, user)).budget;
  } catch (err) {
    if (err instanceof UserError) throw notFound();
    throw err;
  }
}

export async function listPlans(user: User): Promise<Budget[]> {
  return prisma.budget.findMany({
    where: { deleted: false, ...accessibleBudgetWhere(user.id) },
    orderBy: { createdAt: "asc" },
  });
}

export async function loadAccounts(budgetId: string, accountId?: string) {
  const where = { budgetId, ...(accountId ? { id: accountId } : {}) };
  const [accounts, cleared] = await Promise.all([
    prisma.account.findMany({ where, orderBy: { createdAt: "asc" } }),
    // Top-level rows only: a split's lines repeat its parent's amount.
    prisma.transaction.groupBy({
      by: ["accountId"],
      where: { account: where, parentTransactionId: null, cleared: { not: "UNCLEARED" } },
      _sum: { amount: true },
    }),
  ]);
  const clearedByAccount = new Map(cleared.map((row) => [row.accountId, row._sum.amount ?? 0]));
  return accounts.map((account) => toApiAccount(account, clearedByAccount.get(account.id) ?? 0));
}

export async function loadPayees(budgetId: string, payeeId?: string) {
  const payees = await prisma.payee.findMany({
    where: { budgetId, ...(payeeId ? { id: payeeId } : {}) },
    orderBy: { name: "asc" },
  });
  return payees.map(toApiPayee);
}

/** Everything the API says about one Budget Month: its categories with
 * this month's figures, the category groups, and the month's totals. */
async function loadMonth(budgetId: string, month: Date) {
  const [rows, inflowGroup] = await Promise.all([
    getBudgetMonthRows(budgetId, month),
    // Not a section of the budget page (ADR 0008), so not in its rows.
    prisma.categoryGroup.findFirst({
      where: { budgetId, systemKind: "INFLOW" },
      include: { categories: { orderBy: { sortOrder: "asc" } } },
    }),
  ]);
  const { readyToAssign, monthSummary } = rows;

  const hiddenByGroup = new Map<string, ApiCategoryFigures[]>();
  for (const category of rows.hiddenCategories) {
    hiddenByGroup.set(category.groupId, [...(hiddenByGroup.get(category.groupId) ?? []), category]);
  }

  const inflowCategories = (inflowGroup?.categories ?? []).map((category) =>
    toApiCategory(
      {
        id: category.id,
        name: category.name,
        hidden: false,
        budgeted: 0,
        activity: readyToAssign.inflow,
        available: readyToAssign.total,
      },
      inflowGroup!,
      true,
    ),
  );
  const categories = [
    ...inflowCategories,
    ...rows.groups.flatMap((group) =>
      [...group.categories, ...(hiddenByGroup.get(group.id) ?? [])].map((category) =>
        toApiCategory(category, group),
      ),
    ),
  ];
  const groups = [
    ...(inflowGroup ? [{ id: inflowGroup.id, name: inflowGroup.name, hidden: false, internal: true }] : []),
    ...rows.groups.map((group) => ({ id: group.id, name: group.name, hidden: false, internal: false })),
  ];
  const summary = toApiMonthSummary({
    month,
    income: readyToAssign.inflow,
    budgeted: monthSummary.assigned,
    activity: monthSummary.activity,
    readyToAssign: readyToAssign.total,
  });
  return { categories, groups, summary };
}

/** YNAB's category_groups with their categories, for one month. */
export function groupCategories(month: Awaited<ReturnType<typeof loadMonth>>) {
  return month.groups.map((group) => ({
    ...group,
    deleted: false,
    categories: month.categories.filter((category) => category.category_group_id === group.id),
  }));
}

/** Throws 404 when `month` is outside the months the budget page can show. */
async function requirePlanMonth(budgetId: string, month: Date): Promise<void> {
  if (!isInRange(month, await getBudgetMonthRange(budgetId))) throw notFound();
}

/** Every month the budget page can show, oldest first, with its figures.
 * Months load one after another: each month runs history-wide queries, and
 * loading them all at once could exhaust the small connection pool on a
 * budget with years of history. */
export async function loadMonths(budgetId: string) {
  const range = await getBudgetMonthRange(budgetId);
  const months = [];
  for (let month = range.first; month <= range.last; month = addMonths(month, 1)) {
    months.push({ month, ...(await loadMonth(budgetId, month)) });
  }
  return months;
}

async function flagNamesFor(budgetId: string): Promise<FlagNames> {
  const rows = await prisma.budgetFlagName.findMany({ where: { budgetId } });
  return new Map<FlagColor, string>(rows.map((row) => [row.color, row.name]));
}

const transferLink = { select: { id: true, accountId: true, account: { select: { name: true } } } } as const;

const transactionInclude = {
  account: { select: { name: true } },
  payee: { select: { name: true } },
  category: { select: { name: true } },
  transferTransaction: transferLink,
  splitLines: {
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      amount: true,
      memo: true,
      categoryId: true,
      category: { select: { name: true } },
      transferTransaction: transferLink,
    },
  },
} satisfies Prisma.TransactionInclude;

export type TransactionScope =
  | { accountId: string }
  | { categoryId: string }
  | { payeeId: string }
  | { month: Date }
  | { transactionId: string }
  | Record<string, never>;

function scopeWhere(scope: TransactionScope): Prisma.TransactionWhereInput {
  if ("accountId" in scope) return { accountId: scope.accountId };
  // A split's lines carry its categories (ADR 0016): list the split.
  if ("categoryId" in scope) {
    return { OR: [{ categoryId: scope.categoryId }, { splitLines: { some: { categoryId: scope.categoryId } } }] };
  }
  if ("payeeId" in scope) return { payeeId: scope.payeeId };
  if ("month" in scope) return { date: { gte: scope.month, lt: addMonths(scope.month, 1) } };
  if ("transactionId" in scope) return { id: scope.transactionId };
  return {};
}

function typeWhere(type: TransactionListParams["type"]): Prisma.TransactionWhereInput {
  if (type === "unapproved") return { approved: false };
  if (type === "uncategorized") {
    // As the Uncategorized row counts them: on budget, no category, not a
    // split, and not a transfer to another on-budget account (ADR 0007).
    return {
      categoryId: null,
      splitLines: { none: {} },
      account: { onBudget: true },
      OR: [{ transferTransactionId: null }, { transferTransaction: { account: { onBudget: false } } }],
    };
  }
  return {};
}

/** Top-level transactions of a Budget (a split's lines come inside their
 * split), oldest first, as YNAB lists them. */
export async function loadTransactions(
  budgetId: string,
  scope: TransactionScope,
  params: TransactionListParams = { sinceDate: null, type: null },
) {
  const [rows, flagNames] = await Promise.all([
    prisma.transaction.findMany({
      where: {
        AND: [
          { account: { budgetId }, parentTransactionId: null },
          scopeWhere(scope),
          params.sinceDate ? { date: { gte: params.sinceDate } } : {},
          typeWhere(params.type),
        ],
      },
      include: transactionInclude,
      orderBy: [{ date: "asc" }, { createdAt: "asc" }],
    }),
    flagNamesFor(budgetId),
  ]);
  return rows.map((row) => toApiTransaction(row, flagNames));
}

/** 404 unless the account, category or payee a list is scoped to is in
 * this Budget. */
export async function requireInPlan(
  budgetId: string,
  kind: "account" | "category" | "payee",
  id: string,
): Promise<void> {
  const found =
    kind === "account"
      ? await prisma.account.findFirst({ where: { id, budgetId }, select: { id: true } })
      : kind === "payee"
        ? await prisma.payee.findFirst({ where: { id, budgetId }, select: { id: true } })
        : await prisma.category.findFirst({ where: { id, categoryGroup: { budgetId } }, select: { id: true } });
  if (!found) throw notFound();
}

export async function loadScheduledTransactions(budgetId: string, scheduleId?: string) {
  const rows = await prisma.scheduledTransaction.findMany({
    where: { budgetId, ...(scheduleId ? { id: scheduleId } : {}) },
    include: {
      account: { select: { name: true } },
      payee: { select: { name: true } },
      category: { select: { name: true } },
      transferAccount: { select: { name: true } },
    },
    orderBy: [{ nextDate: "asc" }, { createdAt: "asc" }],
  });
  return rows.map(toApiScheduledTransaction);
}

export function planSettings(budget: Budget) {
  return { date_format: DATE_FORMAT, currency_format: currencyFormat(budget.currency) };
}

/** YNAB's PlanSummary. */
export async function planSummary(budget: Budget, { includeAccounts = false } = {}) {
  const [range, accounts] = await Promise.all([
    getBudgetMonthRange(budget.id),
    includeAccounts ? loadAccounts(budget.id) : Promise.resolve(null),
  ]);
  return {
    id: budget.id,
    name: budget.name,
    last_modified_on: budget.updatedAt.toISOString(),
    first_month: isoMonth(range.first),
    last_month: isoMonth(range.last),
    ...planSettings(budget),
    ...(accounts ? { accounts } : {}),
  };
}

/** The default plan YNAB lists beside the plans, when the User set one. */
export async function defaultPlanSummary(user: User, plans: Budget[]) {
  const preferred = plans.find((plan) => plan.id === user.defaultBudgetId);
  return preferred ? planSummary(preferred) : null;
}

/** YNAB's full plan export (PlanDetail): every entity, flat, with
 * categories at the current month. */
export async function planDetail(budget: Budget, current: Date) {
  const [summary, accounts, payees, months, transactions, scheduled] = await Promise.all([
    planSummary(budget),
    loadAccounts(budget.id),
    loadPayees(budget.id),
    loadMonths(budget.id),
    loadTransactions(budget.id, {}),
    loadScheduledTransactions(budget.id),
  ]);
  const currentMonth = months.find((m) => m.month.getTime() === current.getTime()) ?? months.at(-1);
  return {
    ...summary,
    accounts,
    payees,
    payee_locations: [],
    category_groups: (currentMonth?.groups ?? []).map((group) => ({ ...group, deleted: false })),
    categories: currentMonth?.categories ?? [],
    months: months.map((m) => ({ ...m.summary, categories: m.categories })),
    transactions: transactions.map(toTransactionSummary),
    subtransactions: transactions.flatMap((transaction) => transaction.subtransactions),
    scheduled_transactions: scheduled.map(toScheduledTransactionSummary),
    scheduled_subtransactions: [],
  };
}

/** A plan's month for the category and month endpoints: `current` when
 * the path names none (the category list reads this month's figures),
 * else the `{month}` segment, which must be within the plan's range. */
export async function loadPlanMonth(user: User, planId: string, monthParam = "current") {
  const plan = await resolvePlan(user, planId);
  const month = parseApiMonth(monthParam);
  if (monthParam !== "current") await requirePlanMonth(plan.id, month);
  return loadMonth(plan.id, month);
}

/** One category of a loaded month, or 404. */
export function findMonthCategory(month: Awaited<ReturnType<typeof loadMonth>>, categoryId: string) {
  const category = month.categories.find((c) => c.id === categoryId);
  if (!category) throw notFound();
  return category;
}

/** The transactions of one account, category or payee in a plan, after
 * checking that it's in the plan. */
export async function loadScopedTransactions(
  user: User,
  planId: string,
  kind: "account" | "category" | "payee",
  id: string,
  searchParams: URLSearchParams,
) {
  const plan = await resolvePlan(user, planId);
  await requireInPlan(plan.id, kind, id);
  const scope = kind === "account" ? { accountId: id } : kind === "category" ? { categoryId: id } : { payeeId: id };
  return loadTransactions(plan.id, scope, parseTransactionListParams(searchParams));
}
