/**
 * What the MCP tools return (#282, ADR 0023): the budget app's own words
 * and ids, not YNAB's. The tools load data with the REST API's loaders
 * (src/lib/api/planData.ts), so the figures match the API and the budget
 * page, and these mappers rename and trim what the loaders return. Money
 * stays in integer milliunits (AGENTS.md); each amount also comes as a
 * `…_display` string in the budget's currency, for reading aloud.
 */
import type { Budget } from "@prisma/client";
import { formatMilliunits } from "@/lib/money";
import type { loadPlanMonth } from "@/lib/api/planData";
import type {
  toApiAccount,
  toApiPayee,
  toApiScheduledTransaction,
  toApiTransaction,
} from "@/lib/api/ynabShape";
import type { SpendingReport } from "@/lib/spendingReport";

type ApiAccount = ReturnType<typeof toApiAccount>;
type ApiPayee = ReturnType<typeof toApiPayee>;
type ApiTransaction = ReturnType<typeof toApiTransaction>;
type ApiScheduled = ReturnType<typeof toApiScheduledTransaction>;
type LoadedMonth = Awaited<ReturnType<typeof loadPlanMonth>>;

/** An amount in milliunits and the same amount formatted, under `key`
 * and `key_display`. */
function money<K extends string>(key: K, milliunits: number, currency: string) {
  return { [key]: milliunits, [`${key}_display`]: formatMilliunits(milliunits, currency) } as Record<K, number> &
    Record<`${K}_display`, string>;
}

export function toMcpBudget(budget: Budget, defaultBudgetId: string | null) {
  return {
    id: budget.id,
    name: budget.name,
    currency: budget.currency,
    is_default: budget.id === defaultBudgetId,
  };
}

export function toMcpAccount(account: ApiAccount, currency: string) {
  return {
    id: account.id,
    name: account.name,
    type: account.type,
    on_budget: account.on_budget,
    closed: account.closed,
    ...money("balance", account.balance, currency),
    ...money("cleared_balance", account.cleared_balance, currency),
    ...money("uncleared_balance", account.uncleared_balance, currency),
  };
}

export function toMcpPayee(payee: ApiPayee) {
  return { id: payee.id, name: payee.name, hidden: payee.hidden };
}

/** One category's figures for a month, as the budget page shows them. */
export function toMcpMonthCategory(category: LoadedMonth["categories"][number], currency: string) {
  return {
    id: category.id,
    name: category.name,
    hidden: category.hidden,
    ...money("assigned", category.budgeted, currency),
    ...money("activity", category.activity, currency),
    ...money("available", category.balance, currency),
  };
}

/** A Budget Month as the budget page shows it: Ready to Assign, then each
 * group's categories with Assigned, Activity and Available. The internal
 * Inflow: Ready to Assign category (ADR 0008) is left out; its figures are
 * the month's income and Ready to Assign. */
export function toMcpBudgetMonth(month: LoadedMonth, currency: string) {
  const regularGroups = month.groups.filter((group) => !group.internal);
  return {
    month: month.summary.month,
    ...money("ready_to_assign", month.summary.to_be_budgeted, currency),
    ...money("income", month.summary.income, currency),
    ...money("assigned", month.summary.budgeted, currency),
    ...money("activity", month.summary.activity, currency),
    category_groups: regularGroups.map((group) => ({
      id: group.id,
      name: group.name,
      categories: month.categories
        .filter((category) => category.category_group_id === group.id)
        .map((category) => toMcpMonthCategory(category, currency)),
    })),
  };
}

/** Groups and categories without figures, for finding a category's id.
 * The internal Inflow group comes first, as YNAB's API lists it: its
 * Inflow: Ready to Assign category is where a write files income, so an
 * assistant needs its id even though the budget page shows it as Ready to
 * Assign rather than as a row. */
export function toMcpCategoryList(month: LoadedMonth) {
  return month.groups.map((group) => ({
      id: group.id,
      name: group.name,
      categories: month.categories
        .filter((category) => category.category_group_id === group.id)
        .map((category) => ({ id: category.id, name: category.name, hidden: category.hidden })),
  }));
}

export function toMcpTransaction(transaction: ApiTransaction, currency: string) {
  return {
    id: transaction.id,
    date: transaction.date,
    ...money("amount", transaction.amount, currency),
    account_id: transaction.account_id,
    account_name: transaction.account_name,
    payee_id: transaction.payee_id,
    payee_name: transaction.payee_name,
    category_id: transaction.category_id,
    category_name: transaction.category_name,
    memo: transaction.memo,
    cleared: transaction.cleared,
    approved: transaction.approved,
    flag: transaction.flag_color ? { color: transaction.flag_color, name: transaction.flag_name } : null,
    transfer_account_id: transaction.transfer_account_id,
    split_lines: transaction.subtransactions.map((line) => ({
      id: line.id,
      ...money("amount", line.amount, currency),
      category_id: line.category_id,
      category_name: line.category_name,
      memo: line.memo,
      transfer_account_id: line.transfer_account_id,
    })),
  };
}

export function toMcpScheduledTransaction(schedule: ApiScheduled, currency: string) {
  return {
    id: schedule.id,
    next_date: schedule.date_next,
    first_date: schedule.date_first,
    frequency: schedule.frequency,
    ...money("amount", schedule.amount, currency),
    account_id: schedule.account_id,
    account_name: schedule.account_name,
    payee_name: schedule.payee_name,
    category_name: schedule.category_name,
    memo: schedule.memo,
  };
}

export function toMcpSpendingReport(report: SpendingReport, currency: string) {
  return {
    months: report.months,
    ...money("total", report.total, currency),
    ...money("average_per_month", report.averagePerMonth, currency),
    category_groups: report.groups.map((group) => ({
      id: group.id,
      name: group.name,
      ...money("total", group.total, currency),
      categories: group.categories.map((category) => ({
        id: category.id,
        name: category.name,
        ...money("total", category.total, currency),
      })),
    })),
  };
}

export const DEFAULT_TRANSACTION_LIMIT = 100;
export const MAX_TRANSACTION_LIMIT = 500;

/**
 * The newest `limit` transactions on or before `untilDate` (YYYY-MM-DD),
 * newest first. The loaders list oldest first and already apply
 * `since_date`. `truncated` says that older matches were left out, so the
 * client knows to narrow the range.
 */
export function newestTransactions<T extends { date: string }>(
  transactions: T[],
  { untilDate = null, limit = DEFAULT_TRANSACTION_LIMIT }: { untilDate?: string | null; limit?: number } = {},
) {
  const inRange = untilDate ? transactions.filter((t) => t.date <= untilDate) : transactions;
  const capped = Math.min(Math.max(1, Math.trunc(limit)), MAX_TRANSACTION_LIMIT);
  const newestFirst = [...inRange].reverse();
  return {
    transactions: newestFirst.slice(0, capped),
    total_matching: inRange.length,
    truncated: inRange.length > capped,
  };
}
