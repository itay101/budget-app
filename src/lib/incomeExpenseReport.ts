import { formatBudgetMonth } from "@/lib/budgetMonth";
import { roundDiv, type SpendingLine, type SpendingReport } from "@/lib/spendingReport";

/**
 * Income vs Expense (#246), as pure math. Income is what loadIncomeRows
 * selects (money assigned to Ready to Assign, plus uncategorized money in),
 * grouped by payee the way YNAB's report does. Expenses are the Spending
 * report for the same range and filters. Net is income minus expenses.
 * Integer milliunits throughout (AGENTS.md).
 */

export const INCOME_NO_PAYEE_ID = "no-payee";

export type IncomeRow = {
  payeeName: string | null;
  /** For money in from a Tracking account with no payee (ADR 0007): that account's name. */
  transferFrom?: string | null;
  date: Date;
  /** Milliunits. Positive = money in. */
  amount: number;
};

/**
 * An income line. `name` is the payee, or an English stand-in for a line
 * with none; `transferFrom` names the account a payee-less Transfer came
 * from, so a page can say "Transfer from …" in the reader's language (#199).
 */
export type IncomeLine = SpendingLine & { transferFrom?: string };

export type IncomeSection = {
  /** One line per payee, largest income first. */
  lines: IncomeLine[];
  monthTotals: number[];
  total: number;
};

export type IncomeExpenseReport = {
  /** `YYYY-MM`, oldest first. */
  months: string[];
  income: IncomeSection;
  expenses: SpendingReport;
  /** Income minus expenses, per month. */
  netMonthTotals: number[];
  net: number;
  averageIncome: number;
  averageExpenses: number;
  averageNet: number;
  /** Net as a whole percent of income; null when there's no income to measure against. */
  savingsRate: number | null;
};

function sum(values: number[]): number {
  return values.reduce((a, b) => a + b, 0);
}

function average(total: number, months: number): number {
  return months === 0 ? 0 : roundDiv(total, months);
}

function incomeLineId(row: IncomeRow): string {
  if (row.payeeName !== null) return `payee:${row.payeeName}`;
  return row.transferFrom ? `transfer:${row.transferFrom}` : INCOME_NO_PAYEE_ID;
}

function incomeLineName(row: IncomeRow): Pick<IncomeLine, "name" | "transferFrom"> {
  if (row.payeeName !== null) return { name: row.payeeName };
  if (row.transferFrom) return { name: `Transfer from ${row.transferFrom}`, transferFrom: row.transferFrom };
  return { name: "No payee" };
}

function incomeByPayee(rows: IncomeRow[], months: string[]): IncomeSection {
  const monthIndex = new Map(months.map((m, i) => [m, i]));
  const perPayee = new Map<string, IncomeLine>();
  for (const row of rows) {
    const index = monthIndex.get(formatBudgetMonth(row.date));
    if (index === undefined) continue;
    const id = incomeLineId(row);
    const line = perPayee.get(id) ?? {
      id,
      ...incomeLineName(row),
      monthTotals: months.map(() => 0),
      total: 0,
    };
    line.monthTotals[index] += row.amount;
    line.total += row.amount;
    perPayee.set(id, line);
  }
  const lines = [...perPayee.values()]
    .filter((line) => line.monthTotals.some((m) => m !== 0))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  const monthTotals = months.map((_, i) => sum(lines.map((line) => line.monthTotals[i])));
  return { lines, monthTotals, total: sum(monthTotals) };
}

export function buildIncomeExpenseReport({
  incomeRows,
  expenses,
}: {
  incomeRows: IncomeRow[];
  expenses: SpendingReport;
}): IncomeExpenseReport {
  const { months } = expenses;
  const income = incomeByPayee(incomeRows, months);
  const netMonthTotals = months.map((_, i) => income.monthTotals[i] - expenses.monthTotals[i]);
  const net = income.total - expenses.total;
  return {
    months,
    income,
    expenses,
    netMonthTotals,
    net,
    averageIncome: average(income.total, months.length),
    averageExpenses: expenses.averagePerMonth,
    averageNet: average(net, months.length),
    savingsRate: income.total > 0 ? roundDiv(net * 100, income.total) : null,
  };
}
