import { useTranslations } from "next-intl";
import { formatMilliunitsLtr } from "@/lib/money";
import { roundDiv, SPENDING_UNCATEGORIZED_ID } from "@/lib/spendingReport";
import { INCOME_NO_PAYEE_ID, type IncomeExpenseReport, type IncomeLine } from "@/lib/incomeExpenseReport";
import { Card, MonthTableHead, STAT_GRID, StatTile, TABLE_CELL, ZERO_AMOUNT, ScrollableTable } from "@/components/reflect/ReportParts";
import { ChartLegend, MonthColumnChart, type ChartSeries } from "@/components/reflect/MonthColumnChart";

/** A net figure: green when money was left over, red when more went out than came in. */
function netClass(value: number): string {
  return value > 0 ? "text-success" : value < 0 ? "text-danger" : "text-neutral-800";
}

function Summary({ report, currency }: { report: IncomeExpenseReport; currency: string }) {
  const t = useTranslations("reflect");
  const perMonth = (amount: number) => t("perMonth", { amount: formatMilliunitsLtr(amount, currency) });
  return (
    <dl className={`${STAT_GRID} lg:grid-cols-4`}>
      <StatTile
        label={t("incomeExpense.income")}
        value={formatMilliunitsLtr(report.income.total, currency)}
        note={perMonth(report.averageIncome)}
      />
      <StatTile
        label={t("incomeExpense.expenses")}
        value={formatMilliunitsLtr(report.expenses.total, currency)}
        note={perMonth(report.averageExpenses)}
      />
      <StatTile
        label={t("incomeExpense.net")}
        value={formatMilliunitsLtr(report.net, currency)}
        valueClassName={netClass(report.net)}
        note={t("incomeExpense.over", { count: report.months.length })}
      />
      <StatTile
        label={t("incomeExpense.saved")}
        value={report.savingsRate === null ? "—" : `${report.savingsRate}%`}
        valueClassName={report.savingsRate === null ? "text-neutral-800" : netClass(report.savingsRate)}
        note={t("incomeExpense.ofIncome")}
      />
    </dl>
  );
}

function Trend({ report, currency }: { report: IncomeExpenseReport; currency: string }) {
  const t = useTranslations("reflect.incomeExpense");
  const series: ChartSeries[] = [
    { label: t("income"), values: report.income.monthTotals, barClassName: "bg-series-1" },
    { label: t("expenses"), values: report.expenses.monthTotals, barClassName: "bg-series-2" },
  ];
  return (
    <Card
      id="income-expense-trend"
      title={t("trendTitle")}
      subtitle={t("trendSubtitle", { amount: formatMilliunitsLtr(report.averageNet, currency) })}
      aside={<ChartLegend series={series} />}
    >
      <MonthColumnChart
        months={report.months}
        series={series}
        currency={currency}
        tooltipFooter={(i) => (
          <span className="mt-1 flex border-t border-neutral-600 pt-1">
            {t("net")}
            <span className="ms-auto ps-200 font-medium">
              {formatMilliunitsLtr(report.netMonthTotals[i], currency)}
            </span>
          </span>
        )}
      />
    </Card>
  );
}

const cell = TABLE_CELL;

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
  const figure = (value: number) => (
    <span className={value === 0 ? ZERO_AMOUNT : valueClassName?.(value)}>{formatMilliunitsLtr(value, currency)}</span>
  );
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

/** A line's name in the reader's language, for the lines the report names itself. */
function useLineName() {
  const t = useTranslations("reflect.incomeExpense");
  return (line: IncomeLine) => {
    if (line.transferFrom) return t("transferFrom", { account: line.transferFrom });
    if (line.id === INCOME_NO_PAYEE_ID) return t("noPayee");
    if (line.id === SPENDING_UNCATEGORIZED_ID) return t("uncategorized");
    return line.name;
  };
}

/** Income by payee, expenses by category group, and net, month by month. */
function MonthTable({ report, currency }: { report: IncomeExpenseReport; currency: string }) {
  const months = report.months.length;
  const t = useTranslations("reflect");
  const lineName = useLineName();
  const lines = (items: IncomeLine[]) =>
    items.map((line) => (
      <Row key={line.id} {...line} name={lineName(line)} months={months} currency={currency} kind="line" />
    ));
  return (
    <Card id="income-expense-table" title={t("table.byMonth")}>
      <ScrollableTable labelledBy="income-expense-table">
        <table className="min-w-full text-small text-neutral-800">
          <MonthTableHead months={report.months} label={t("incomeExpense.rowLabel")} />
          <tbody className="border-t border-neutral-200">
            <Row name={t("incomeExpense.income")} {...report.income} months={months} currency={currency} kind="section" />
            {lines(report.income.lines)}
          </tbody>
          <tbody className="border-t border-neutral-200">
            <Row name={t("incomeExpense.expenses")} {...report.expenses} months={months} currency={currency} kind="section" />
            {lines(report.expenses.groups)}
          </tbody>
          <tbody className="border-t-2 border-neutral-200">
            <Row
              name={t("incomeExpense.net")}
              monthTotals={report.netMonthTotals}
              total={report.net}
              months={months}
              currency={currency}
              kind="net"
              valueClassName={netClass}
            />
          </tbody>
        </table>
      </ScrollableTable>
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
  const t = useTranslations("reflect.incomeExpense");
  return (
    <div className="space-y-300">
      <Summary report={report} currency={currency} />
      {categoriesPicked && (
        <p className="text-small text-neutral-600">{t("categoriesNote")}</p>
      )}
      {empty ? (
        <div className="rounded-xl border border-dashed border-neutral-200 bg-neutral-100 px-300 py-400 text-center">
          <p className="text-body text-neutral-600">{t("empty")}</p>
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
