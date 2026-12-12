import { formatMilliunitsLtr } from "@/lib/money";
import { monthLabel, parseBudgetMonth } from "@/lib/budgetMonth";
import {
  roundDiv,
  SPENDING_UNCATEGORIZED_ID,
  type SpendingGroup,
  type SpendingLine,
  type SpendingReport,
} from "@/lib/spendingReport";
import { Amount, Card, percentOf, shortMonth, StatTile } from "@/components/reflect/ReportParts";
import { MonthColumnChart } from "@/components/reflect/MonthColumnChart";

/** A group's category rows; Uncategorized is one row, so it isn't repeated under itself. */
function categoryRows(group: SpendingGroup): SpendingLine[] {
  return group.id === SPENDING_UNCATEGORIZED_ID ? [] : group.categories;
}

function Summary({ report, currency }: { report: SpendingReport; currency: string }) {
  const highest = report.monthTotals.reduce((best, value, i) => (value > report.monthTotals[best] ? i : best), 0);
  const hasHighest = report.monthTotals[highest] > 0;
  return (
    <dl className="grid grid-cols-1 gap-200 sm:grid-cols-3">
      <StatTile
        label="Total spending"
        value={formatMilliunitsLtr(report.total, currency)}
        note={`${report.months.length} ${report.months.length === 1 ? "month" : "months"}`}
      />
      <StatTile label="Average per month" value={formatMilliunitsLtr(report.averagePerMonth, currency)} />
      {hasHighest && (
        <StatTile
          label="Highest month"
          value={formatMilliunitsLtr(report.monthTotals[highest], currency)}
          note={monthLabel(parseBudgetMonth(report.months[highest])!)}
        />
      )}
    </dl>
  );
}

/** Spending per month, with a dashed average line. */
function MonthlyTrend({ report, currency }: { report: SpendingReport; currency: string }) {
  return (
    <Card
      id="spending-trend"
      title="Spending by month"
      subtitle={`Average ${formatMilliunitsLtr(report.averagePerMonth, currency)} a month`}
    >
      <MonthColumnChart
        months={report.months}
        series={[{ label: "Spending", values: report.monthTotals, barClassName: "bg-brand-700" }]}
        currency={currency}
        reference={{ label: "Avg", value: report.averagePerMonth }}
      />
    </Card>
  );
}

function Chevron() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      className="size-4 shrink-0 text-neutral-600 transition-transform group-open:rotate-90 rtl:-scale-x-100"
    >
      <path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function BreakdownRow({
  line,
  max,
  currency,
  share,
  expandable = false,
  nested = false,
}: {
  line: SpendingLine;
  max: number;
  currency: string;
  share: number;
  expandable?: boolean;
  nested?: boolean;
}) {
  return (
    <div className={`flex items-center gap-200 ${nested ? "py-100 ps-8" : "py-200"}`}>
      {!nested && (expandable ? <Chevron /> : <span aria-hidden className="size-4 shrink-0" />)}
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-baseline justify-between gap-200">
          <span className={`min-w-0 truncate text-body text-neutral-800 ${nested ? "" : "font-medium"}`}>{line.name}</span>
          <span className="shrink-0 text-body tabular-nums text-neutral-800">
            <Amount value={line.total} currency={currency} />
          </span>
        </div>
        <div className="flex items-center gap-200">
          <div aria-hidden className="h-1.5 flex-1 rounded-full bg-neutral-100">
            <div
              className={`h-1.5 rounded-full ${nested ? "bg-brand-700/60" : "bg-brand-700"}`}
              style={{ width: `${percentOf(line.total, max)}%` }}
            />
          </div>
          <span className="w-10 shrink-0 text-end text-small tabular-nums text-neutral-600">{share}%</span>
        </div>
      </div>
    </div>
  );
}

/** Each group's share of the total, largest first; a group opens to its categories. */
function Breakdown({ report, currency }: { report: SpendingReport; currency: string }) {
  const max = Math.max(0, ...report.groups.map((g) => g.total));
  const share = (value: number) => (report.total > 0 && value > 0 ? roundDiv(value * 100, report.total) : 0);
  return (
    <Card id="spending-breakdown" title="Breakdown" subtitle="Share of total spending, by category group">
      <ul className="divide-y divide-neutral-200 border-t border-neutral-200">
        {report.groups.map((group) => {
          const categories = categoryRows(group);
          return (
            <li key={group.id} className="px-300">
              {categories.length === 0 ? (
                <BreakdownRow line={group} max={max} currency={currency} share={share(group.total)} />
              ) : (
                <details className="group">
                  <summary className="cursor-pointer list-none rounded-md outline-none focus-visible:ring-2 focus-visible:ring-brand-700 [&::-webkit-details-marker]:hidden">
                    <BreakdownRow
                      line={group}
                      max={max}
                      currency={currency}
                      share={share(group.total)}
                      expandable
                    />
                  </summary>
                  <ul className="pb-200">
                    {categories.map((category) => (
                      <li key={category.id}>
                        <BreakdownRow
                          line={category}
                          max={max}
                          currency={currency}
                          share={share(category.total)}
                          nested
                        />
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

/** Category × month, with each row's total and monthly average. */
function MonthTable({ report, currency }: { report: SpendingReport; currency: string }) {
  const average = (line: SpendingLine) => roundDiv(line.total, report.months.length);
  const cell = "px-200 py-100 text-end tabular-nums whitespace-nowrap";
  const nameCell = "sticky start-0 px-300 py-100 text-start";
  return (
    <Card id="spending-table" title="By category and month">
      <div className="overflow-x-auto border-t border-neutral-200">
        <table className="min-w-full text-small text-neutral-800">
          <thead>
            <tr className="bg-neutral-100 text-neutral-600">
              <th scope="col" className={`${nameCell} bg-neutral-100 font-medium`}>
                Category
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
          {report.groups.map((group) => (
            <tbody key={group.id} className="border-t border-neutral-200">
              <tr className="font-medium">
                <th scope="row" className={`${nameCell} bg-neutral-0`}>
                  {group.name}
                </th>
                {group.monthTotals.map((value, i) => (
                  <td key={i} className={cell}>
                    <Amount value={value} currency={currency} />
                  </td>
                ))}
                <td className={cell + " border-s border-neutral-200"}>
                  <Amount value={average(group)} currency={currency} />
                </td>
                <td className={cell}>
                  <Amount value={group.total} currency={currency} />
                </td>
              </tr>
              {categoryRows(group).map((category) => (
                <tr key={category.id} className="group/row text-neutral-600 hover:bg-neutral-100">
                  <th scope="row" className="sticky start-0 bg-neutral-0 py-100 ps-10 pe-200 text-start font-normal group-hover/row:bg-neutral-100">
                    {category.name}
                  </th>
                  {category.monthTotals.map((value, i) => (
                    <td key={i} className={cell}>
                      <Amount value={value} currency={currency} />
                    </td>
                  ))}
                  <td className={cell + " border-s border-neutral-200"}>
                    <Amount value={average(category)} currency={currency} />
                  </td>
                  <td className={cell}>
                    <Amount value={category.total} currency={currency} />
                  </td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </Card>
  );
}

/**
 * Spending Breakdown and Trends (#246). Amounts are spending, so a
 * positive figure is money out; a category whose refunds outweigh its
 * spending shows a negative figure in green.
 */
export function SpendingReportView({ report, currency }: { report: SpendingReport; currency: string }) {
  return (
    <div className="space-y-300">
      <Summary report={report} currency={currency} />

      {report.groups.length === 0 ? (
        <div className="rounded-xl border border-dashed border-neutral-200 bg-neutral-100 px-300 py-400 text-center">
          <p className="text-body text-neutral-600">No spending in this range.</p>
        </div>
      ) : (
        <>
          <MonthlyTrend report={report} currency={currency} />
          <Breakdown report={report} currency={currency} />
          <MonthTable report={report} currency={currency} />
        </>
      )}
    </div>
  );
}
