import { formatMilliunitsLtr } from "@/lib/money";
import { roundDiv, type SpendingLine } from "@/lib/spendingReport";
import type { IncomeExpenseReport } from "@/lib/incomeExpenseReport";
import { Card, shortMonth, StatTile } from "@/components/reflect/ReportParts";
import { ChartLegend, MonthColumnChart, type ChartSeries } from "@/components/reflect/MonthColumnChart";

/** A net figure: green when money was left over, red when more went out than came in. */
function netClass(value: number): string {
  return value > 0 ? "text-success" : value < 0 ? "text-danger" : "text-neutral-800";
}

function Summary({ report, currency }: { report: IncomeExpenseReport; currency: string }) {
  const months = `${report.months.length} ${report.months.length === 1 ? "month" : "months"}`;
  return (
    <dl className="grid grid-cols-1 gap-200 sm:grid-cols-2 lg:grid-cols-4">
      <StatTile
        label="Income"
        value={formatMilliunitsLtr(report.income.total, currency)}
        note={`${formatMilliunitsLtr(report.averageIncome, currency)} a month`}
      />
      <StatTile
        label="Expenses"
        value={formatMilliunitsLtr(report.expenses.total, currency)}
        note={`${formatMilliunitsLtr(report.averageExpenses, currency)} a month`}
      />
      <StatTile
        label="Net"
        value={formatMilliunitsLtr(report.net, currency)}
        valueClassName={netClass(report.net)}
        note={`Over ${months}`}
      />
      <StatTile
        label="Saved"
        value={report.savingsRate === null ? "—" : `${report.savingsRate}%`}
        valueClassName={report.savingsRate === null ? "text-neutral-800" : netClass(report.savingsRate)}
        note="Of income"
      />
    </dl>
  );
}

function Trend({ report, currency }: { report: IncomeExpenseReport; currency: string }) {
  const series: ChartSeries[] = [
    { label: "Income", values: report.income.monthTotals, barClassName: "bg-series-1" },
    { label: "Expenses", values: report.expenses.monthTotals, barClassName: "bg-series-2" },
  ];
  return (
    <Card
      id="income-expense-trend"
      title="Income and expenses by month"
      subtitle={`Net ${formatMilliunitsLtr(report.averageNet, currency)} a month on average`}
      aside={<ChartLegend series={series} />}
    >
      <MonthColumnChart
        months={report.months}
        series={series}
        currency={currency}
        tooltipFooter={(i) => (
          <span className="mt-1 flex border-t border-neutral-600 pt-1">
            Net
            <span className="ms-auto ps-200 font-medium">
              {formatMilliunitsLtr(report.netMonthTotals[i], currency)}
            </span>
          </span>
        )}
      />
    </Card>
  );
}

const cell = "px-200 py-100 text-end tabular-nums whitespace-nowrap";

/** One row of the table: a name, a figure per month, the average and the total. */
function Row({
  name,
  monthTotals,
  total,
  months,
  currency,
  kind,
  valueClassName,
}: {
  name: string;
  monthTotals: number[];
  total: number;
  months: number;
  currency: string;
  kind: "section" | "line" | "net";
  valueClassName?: (value: number) => string | undefined;
}) {
  const rowClass =
    kind === "line" ? "group/row text-neutral-600 hover:bg-neutral-100" : kind === "net" ? "font-semibold" : "font-medium";
  const nameClass =
    kind === "line"
      ? "sticky start-0 bg-neutral-0 py-100 ps-10 pe-200 text-start font-normal group-hover/row:bg-neutral-100"
      : "sticky start-0 bg-neutral-0 px-300 py-100 text-start";
  const figure = (value: number) => <span className={valueClassName?.(value)}>{formatMilliunitsLtr(value, currency)}</span>;
  return (
    <tr className={rowClass}>
      <th scope="row" className={nameClass}>
        {name}
      </th>
      {monthTotals.map((value, i) => (
        <td key={i} className={cell}>
          {figure(value)}
        </td>
      ))}
      <td className={cell + " border-s border-neutral-200"}>{figure(months === 0 ? 0 : roundDiv(total, months))}</td>
      <td className={cell}>{figure(total)}</td>
    </tr>
  );
}

/** Income by payee, expenses by category group, and net, month by month. */
function MonthTable({ report, currency }: { report: IncomeExpenseReport; currency: string }) {
  const months = report.months.length;
  const lines = (items: SpendingLine[]) =>
    items.map((line) => (
      <Row key={line.id} {...line} months={months} currency={currency} kind="line" />
    ));
  return (
    <Card id="income-expense-table" title="By month">
      <div className="overflow-x-auto border-t border-neutral-200">
        <table className="min-w-full text-small text-neutral-800">
          <thead>
            <tr className="bg-neutral-100 text-neutral-600">
              <th scope="col" className="sticky start-0 bg-neutral-100 px-300 py-100 text-start font-medium">
                Payee or category group
              </th>
              {report.months.map((month) => (
                <th key={month} scope="col" className={cell + " font-medium"}>
                  {shortMonth(month)}
                </th>
              ))}
              <th scope="col" className={cell + " border-s border-neutral-200 font-medium"}>
                Average
              </th>
              <th scope="col" className={cell + " font-medium"}>
                Total
              </th>
            </tr>
          </thead>
          <tbody className="border-t border-neutral-200">
            <Row name="Income" {...report.income} months={months} currency={currency} kind="section" />
            {lines(report.income.lines)}
          </tbody>
          <tbody className="border-t border-neutral-200">
            <Row name="Expenses" {...report.expenses} months={months} currency={currency} kind="section" />
            {lines(report.expenses.groups)}
          </tbody>
          <tbody className="border-t-2 border-neutral-200">
            <Row
              name="Net"
              monthTotals={report.netMonthTotals}
              total={report.net}
              months={months}
              currency={currency}
              kind="net"
              valueClassName={netClass}
            />
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/**
 * Income vs Expense (#246): what came in, what went out, and what was
 * left, month by month. Expenses are the Spending report's figures.
 */
export function IncomeExpenseReportView({
  report,
  currency,
  categoriesPicked = false,
}: {
  report: IncomeExpenseReport;
  currency: string;
  /** True when the category filter is set; it narrows expenses only. */
  categoriesPicked?: boolean;
}) {
  const empty = report.income.lines.length === 0 && report.expenses.groups.length === 0;
  return (
    <div className="space-y-300">
      <Summary report={report} currency={currency} />
      {categoriesPicked && (
        <p className="text-small text-neutral-600">The category filter narrows expenses only; income shows in full.</p>
      )}
      {empty ? (
        <div className="rounded-xl border border-dashed border-neutral-200 bg-neutral-100 px-300 py-400 text-center">
          <p className="text-body text-neutral-600">No income or spending in this range.</p>
        </div>
      ) : (
        <>
          <Trend report={report} currency={currency} />
          <MonthTable report={report} currency={currency} />
        </>
      )}
    </div>
  );
}
