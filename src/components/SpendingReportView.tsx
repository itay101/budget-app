import { formatMilliunitsLtr } from "@/lib/money";
import { monthLabel, parseBudgetMonth } from "@/lib/budgetMonth";
import {
  roundDiv,
  SPENDING_UNCATEGORIZED_ID,
  type SpendingGroup,
  type SpendingLine,
  type SpendingReport,
} from "@/lib/spendingReport";

function shortMonth(key: string): string {
  return monthLabel(parseBudgetMonth(key)!, "short");
}

/** A bar's length as a whole percent of the largest value; zero for no spending or a net refund. */
/** A group's category rows; Uncategorized is one row, so it isn't repeated under itself. */
function categoryRows(group: SpendingGroup): SpendingLine[] {
  return group.id === SPENDING_UNCATEGORIZED_ID ? [] : group.categories;
}

function percentOf(value: number, max: number): number {
  return value <= 0 || max <= 0 ? 0 : Math.max(1, roundDiv(value * 100, max));
}

function Amount({ value, currency }: { value: number; currency: string }) {
  return <span className={value < 0 ? "text-success" : undefined}>{formatMilliunitsLtr(value, currency)}</span>;
}

function Bar({ percent }: { percent: number }) {
  return (
    <div aria-hidden className="h-2 w-full rounded-full bg-neutral-100">
      <div className="h-2 rounded-full bg-brand-700" style={{ width: `${percent}%` }} />
    </div>
  );
}

/** Spending per month as vertical bars: the trend at a glance. */
function MonthlyTrend({ report, currency }: { report: SpendingReport; currency: string }) {
  const max = Math.max(0, ...report.monthTotals);
  return (
    <section aria-labelledby="spending-trend" className="space-y-100">
      <h2 id="spending-trend" className="text-h3 text-neutral-800">
        Spending by month
      </h2>
      <ol className="flex h-48 items-end gap-100 overflow-x-auto pb-100">
        {report.months.map((month, i) => (
          <li key={month} className="flex h-full min-w-16 flex-1 flex-col items-center gap-1">
            <span className="text-small text-neutral-600">{formatMilliunitsLtr(report.monthTotals[i], currency)}</span>
            <div aria-hidden className="flex w-full flex-1 items-end justify-center">
              <div
                className="w-full max-w-16 rounded-t-sm bg-brand-700"
                style={{ height: `${percentOf(report.monthTotals[i], max)}%` }}
              />
            </div>
            <span className="text-small text-neutral-800">{shortMonth(month)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function BreakdownRow({ line, max, currency, share }: { line: SpendingLine; max: number; currency: string; share: number }) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-200">
        <span className="min-w-0 truncate text-body text-neutral-800">{line.name}</span>
        <span className="shrink-0 text-body tabular-nums text-neutral-800">
          <Amount value={line.total} currency={currency} />
          <span className="ml-100 text-small text-neutral-600">{share}%</span>
        </span>
      </div>
      <Bar percent={percentOf(line.total, max)} />
    </div>
  );
}

/** Each group's share of the total, largest first; a group opens to its categories. */
function Breakdown({ report, currency }: { report: SpendingReport; currency: string }) {
  const max = Math.max(0, ...report.groups.map((g) => g.total));
  const share = (value: number) => (report.total > 0 && value > 0 ? roundDiv(value * 100, report.total) : 0);
  return (
    <section aria-labelledby="spending-breakdown" className="space-y-100">
      <h2 id="spending-breakdown" className="text-h3 text-neutral-800">
        Breakdown
      </h2>
      <ul className="space-y-200">
        {report.groups.map((group) => {
          const row = <BreakdownRow line={group} max={max} currency={currency} share={share(group.total)} />;
          const categories = categoryRows(group);
          return (
            <li key={group.id}>
              {categories.length === 0 ? (
                row
              ) : (
                <details>
                  <summary className="cursor-pointer list-none">{row}</summary>
                  <ul className="mt-100 space-y-100 border-l border-neutral-200 pl-200">
                    {categories.map((category) => (
                      <li key={category.id}>
                        <BreakdownRow line={category} max={max} currency={currency} share={share(category.total)} />
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Category × month, with each row's total and monthly average. */
function MonthTable({ report, currency }: { report: SpendingReport; currency: string }) {
  const average = (line: SpendingLine) => roundDiv(line.total, report.months.length);
  const cell = "px-100 py-1 text-right tabular-nums whitespace-nowrap";
  return (
    <section aria-labelledby="spending-table" className="space-y-100">
      <h2 id="spending-table" className="text-h3 text-neutral-800">
        By category and month
      </h2>
      <div className="overflow-x-auto">
        <table className="min-w-full text-small text-neutral-800">
          <thead>
            <tr className="border-b border-neutral-200 text-neutral-600">
              <th scope="col" className="px-100 py-1 text-left font-medium">
                Category
              </th>
              {report.months.map((month) => (
                <th key={month} scope="col" className={cell + " font-medium"}>
                  {shortMonth(month)}
                </th>
              ))}
              <th scope="col" className={cell + " font-medium"}>
                Average
              </th>
              <th scope="col" className={cell + " font-medium"}>
                Total
              </th>
            </tr>
          </thead>
          {report.groups.map((group) => (
            <tbody key={group.id} className="border-b border-neutral-200">
              <tr className="bg-neutral-100 font-medium">
                <th scope="row" className="px-100 py-1 text-left">
                  {group.name}
                </th>
                {group.monthTotals.map((value, i) => (
                  <td key={i} className={cell}>
                    <Amount value={value} currency={currency} />
                  </td>
                ))}
                <td className={cell}>
                  <Amount value={average(group)} currency={currency} />
                </td>
                <td className={cell}>
                  <Amount value={group.total} currency={currency} />
                </td>
              </tr>
              {categoryRows(group).map((category) => (
                <tr key={category.id}>
                  <th scope="row" className="py-1 pl-300 pr-100 text-left font-normal">
                    {category.name}
                  </th>
                  {category.monthTotals.map((value, i) => (
                    <td key={i} className={cell}>
                      <Amount value={value} currency={currency} />
                    </td>
                  ))}
                  <td className={cell}>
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
    </section>
  );
}

/**
 * Spending Breakdown and Trends (#246). Amounts are spending, so a
 * positive figure is money out; a category whose refunds outweigh its
 * spending shows a negative figure in green.
 */
export function SpendingReportView({ report, currency }: { report: SpendingReport; currency: string }) {
  return (
    <div className="space-y-400">
      <dl className="grid grid-cols-2 gap-200 sm:max-w-md">
        <div>
          <dt className="text-small text-neutral-600">Total spending</dt>
          <dd className="text-h2 text-neutral-800">{formatMilliunitsLtr(report.total, currency)}</dd>
        </div>
        <div>
          <dt className="text-small text-neutral-600">Average per month</dt>
          <dd className="text-h2 text-neutral-800">{formatMilliunitsLtr(report.averagePerMonth, currency)}</dd>
        </div>
      </dl>

      {report.groups.length === 0 ? (
        <p className="text-body text-neutral-600">No spending in this range.</p>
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
