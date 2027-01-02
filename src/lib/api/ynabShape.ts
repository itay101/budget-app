/**
 * Pure mappers from the app's rows to YNAB's API shape (#278, ADR 0022):
 * YNAB's field names, ISO dates and milliunits, which is already how the
 * app stores money (src/lib/money.ts). Kept free of Prisma queries so each
 * mapping is unit tested on plain objects.
 */
import type {
  AccountType,
  ClearedStatus,
  FlagColor,
  ScheduleFrequency,
} from "@prisma/client";
import { formatBudgetMonth } from "@/lib/budgetMonth";
import { getCurrencySymbol } from "@/lib/money";
import { transferPayeeName } from "@/lib/transfers";

/** A date as YYYY-MM-DD. Transaction dates are stored as UTC midnights. */
export function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** A Budget Month as YNAB writes months: the 1st, YYYY-MM-01. */
export function isoMonth(month: Date): string {
  return `${formatBudgetMonth(month)}-01`;
}

const ACCOUNT_TYPES: Record<AccountType, string> = {
  CHECKING: "checking",
  SAVINGS: "savings",
  CREDIT_CARD: "creditCard",
  CASH: "cash",
  LINE_OF_CREDIT: "lineOfCredit",
  OTHER: "otherAsset",
  LIABILITY: "otherLiability",
  MORTGAGE: "mortgage",
  AUTO_LOAN: "autoLoan",
  STUDENT_LOAN: "studentLoan",
  PERSONAL_LOAN: "personalLoan",
  MEDICAL_DEBT: "medicalDebt",
  OTHER_DEBT: "otherDebt",
};

const CLEARED: Record<ClearedStatus, string> = {
  UNCLEARED: "uncleared",
  CLEARED: "cleared",
  RECONCILED: "reconciled",
};

const FREQUENCIES: Record<ScheduleFrequency, string> = {
  ONCE: "never",
  DAILY: "daily",
  WEEKLY: "weekly",
  EVERY_OTHER_WEEK: "everyOtherWeek",
  TWICE_A_MONTH: "twiceAMonth",
  EVERY_FOUR_WEEKS: "every4Weeks",
  MONTHLY: "monthly",
  EVERY_OTHER_MONTH: "everyOtherMonth",
  EVERY_THREE_MONTHS: "every3Months",
  EVERY_FOUR_MONTHS: "every4Months",
  TWICE_A_YEAR: "twiceAYear",
  YEARLY: "yearly",
  EVERY_OTHER_YEAR: "everyOtherYear",
};

/** YNAB's date_format. The app has no per-budget date setting. */
export const DATE_FORMAT = { format: "YYYY-MM-DD" } as const;

/** YNAB's currency_format for an ISO currency code, worked out from Intl
 * the way src/lib/money.ts formats amounts. */
export function currencyFormat(isoCode: string) {
  const formatter = new Intl.NumberFormat("en-US", { style: "currency", currency: isoCode });
  const parts = formatter.formatToParts(123456.789);
  const index = (type: Intl.NumberFormatPartTypes) => parts.findIndex((p) => p.type === type);
  const decimalDigits = formatter.resolvedOptions().maximumFractionDigits ?? 2;
  const example = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: decimalDigits,
    maximumFractionDigits: decimalDigits,
  }).format(123456.789);
  return {
    iso_code: isoCode,
    example_format: example,
    decimal_digits: decimalDigits,
    decimal_separator: parts[index("decimal")]?.value ?? ".",
    symbol_first: index("currency") < index("integer"),
    group_separator: parts[index("group")]?.value ?? ",",
    currency_symbol: getCurrencySymbol(isoCode),
    display_symbol: true,
  };
}

export type ApiAccountRow = {
  id: string;
  name: string;
  type: AccountType;
  onBudget: boolean;
  closed: boolean;
  balance: number;
};

/** An Account, with its cleared balance worked out by the caller. */
export function toApiAccount(account: ApiAccountRow, clearedBalance: number) {
  return {
    id: account.id,
    name: account.name,
    type: ACCOUNT_TYPES[account.type],
    on_budget: account.onBudget,
    closed: account.closed,
    note: null,
    balance: account.balance,
    cleared_balance: clearedBalance,
    uncleared_balance: account.balance - clearedBalance,
    // Transfers have no payee row here (ADR 0007).
    transfer_payee_id: null,
    deleted: false,
  };
}

export function toApiPayee(payee: { id: string; name: string; hidden: boolean }) {
  return {
    id: payee.id,
    name: payee.name,
    transfer_account_id: null,
    deleted: false,
    hidden: payee.hidden,
  };
}

export type ApiCategoryFigures = {
  id: string;
  name: string;
  hidden: boolean;
  budgeted: number;
  activity: number;
  /** Available after this month (ADR 0009). */
  available: number;
};

export function toApiCategory(
  category: ApiCategoryFigures,
  group: { id: string; name: string },
  internal = false,
) {
  return {
    id: category.id,
    category_group_id: group.id,
    category_group_name: group.name,
    name: category.name,
    hidden: category.hidden,
    internal,
    original_category_group_id: null,
    note: null,
    budgeted: category.budgeted,
    activity: category.activity,
    balance: category.available,
    deleted: false,
  };
}

export type ApiMonthFigures = {
  month: Date;
  income: number;
  budgeted: number;
  activity: number;
  readyToAssign: number;
};

export function toApiMonthSummary(month: ApiMonthFigures) {
  return {
    month: isoMonth(month.month),
    note: null,
    income: month.income,
    budgeted: month.budgeted,
    activity: month.activity,
    to_be_budgeted: month.readyToAssign,
    age_of_money: null,
    deleted: false,
  };
}

type TransferLink = { id: string; accountId: string; account: { name: string } } | null;

export type ApiSplitLineRow = {
  id: string;
  amount: number;
  memo: string | null;
  categoryId: string | null;
  category: { name: string } | null;
  transferTransaction: TransferLink;
};

export type ApiTransactionRow = {
  id: string;
  date: Date;
  amount: number;
  memo: string | null;
  cleared: ClearedStatus;
  approved: boolean;
  flag: FlagColor | null;
  accountId: string;
  account: { name: string };
  payeeId: string | null;
  payee: { name: string } | null;
  categoryId: string | null;
  category: { name: string } | null;
  importedPayeeName: string | null;
  transferTransaction: TransferLink;
  splitLines: ApiSplitLineRow[];
};

export type FlagNames = ReadonlyMap<FlagColor, string>;

function flagFields(flag: FlagColor | null, flagNames: FlagNames) {
  return {
    flag_color: flag ? flag.toLowerCase() : null,
    flag_name: flag ? (flagNames.get(flag) ?? null) : null,
  };
}

function toApiSubtransaction(line: ApiSplitLineRow, parentId: string) {
  return {
    id: line.id,
    transaction_id: parentId,
    amount: line.amount,
    memo: line.memo,
    payee_id: null,
    payee_name: line.transferTransaction ? transferPayeeName(line.transferTransaction.account.name) : null,
    category_id: line.categoryId,
    category_name: line.category?.name ?? null,
    transfer_account_id: line.transferTransaction?.accountId ?? null,
    transfer_transaction_id: line.transferTransaction?.id ?? null,
    deleted: false,
  };
}

/** A top-level Transaction. A Split (ADR 0016) carries its lines as
 * subtransactions and no category of its own; a Transfer (ADR 0007) has no
 * payee row, so its payee name comes from the other account. */
export function toApiTransaction(row: ApiTransactionRow, flagNames: FlagNames) {
  const transfer = row.transferTransaction;
  return {
    id: row.id,
    date: isoDate(row.date),
    amount: row.amount,
    memo: row.memo,
    cleared: CLEARED[row.cleared],
    approved: row.approved,
    ...flagFields(row.flag, flagNames),
    account_id: row.accountId,
    account_name: row.account.name,
    payee_id: transfer ? null : row.payeeId,
    payee_name: transfer ? transferPayeeName(transfer.account.name) : (row.payee?.name ?? null),
    category_id: row.splitLines.length > 0 ? null : row.categoryId,
    category_name: row.splitLines.length > 0 ? null : (row.category?.name ?? null),
    transfer_account_id: transfer?.accountId ?? null,
    transfer_transaction_id: transfer?.id ?? null,
    matched_transaction_id: null,
    import_id: null,
    import_payee_name: row.importedPayeeName,
    import_payee_name_original: row.importedPayeeName,
    debt_transaction_type: null,
    deleted: false,
    subtransactions: row.splitLines.map((line) => toApiSubtransaction(line, row.id)),
  };
}

export type ApiScheduledRow = {
  id: string;
  anchorDate: Date;
  nextDate: Date;
  frequency: ScheduleFrequency;
  amount: number;
  memo: string | null;
  accountId: string;
  account: { name: string };
  payeeId: string | null;
  payee: { name: string } | null;
  categoryId: string | null;
  category: { name: string } | null;
  transferAccountId: string | null;
  transferAccount: { name: string } | null;
};

/** A Scheduled Transaction (ADR 0015). It has no flag and no split lines. */
export function toApiScheduledTransaction(row: ApiScheduledRow) {
  const transferName = row.transferAccount?.name;
  return {
    id: row.id,
    date_first: isoDate(row.anchorDate),
    date_next: isoDate(row.nextDate),
    frequency: FREQUENCIES[row.frequency],
    amount: row.amount,
    memo: row.memo,
    flag_color: null,
    flag_name: null,
    account_id: row.accountId,
    account_name: row.account.name,
    payee_id: transferName ? null : row.payeeId,
    payee_name: transferName ? transferPayeeName(transferName) : (row.payee?.name ?? null),
    category_id: row.categoryId,
    category_name: row.category?.name ?? null,
    transfer_account_id: row.transferAccountId,
    deleted: false,
    subtransactions: [],
  };
}

function omitKeys<T extends object, K extends keyof T>(value: T, keys: readonly K[]): Omit<T, K> {
  const copy = { ...value };
  for (const key of keys) delete copy[key];
  return copy;
}

const DETAIL_ONLY = ["account_name", "payee_name", "category_name", "subtransactions"] as const;

/** The plan export lists entities flat, without the names a detail adds
 * (YNAB's TransactionSummary and ScheduledTransactionSummary). */
export function toTransactionSummary(transaction: ReturnType<typeof toApiTransaction>) {
  return omitKeys(transaction, DETAIL_ONLY);
}

export function toScheduledTransactionSummary(schedule: ReturnType<typeof toApiScheduledTransaction>) {
  return omitKeys(schedule, DETAIL_ONLY);
}
