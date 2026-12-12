import type { ReactNode } from "react";
import { formatMilliunitsLtr } from "@/lib/money";
import { monthLabel, parseBudgetMonth } from "@/lib/budgetMonth";
import { axisTicks, formatAxisMilliunits } from "@/lib/chartAxis";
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

/** Just the month's short name ("Jul"), for the chart's month axis. */
function monthName(key: string): string {
  return parseBudgetMonth(key)!.toLocaleString("en-US", { month: "short", timeZone: "UTC" });
}

/** A group's category rows; Uncategorized is one row, so it isn't repeated under itself. */
function categoryRows(group: SpendingGroup): SpendingLine[] {
  return group.id === SPENDING_UNCATEGORIZED_ID ? [] : group.categories;
}

/** A bar's length as a whole percent of the largest value; zero for no spending or a net refund. */
function percentOf(value: number, max: number): number {
  return value <= 0 || max <= 0 ? 0 : Math.max(1, roundDiv(value * 100, max));
}

function Amount({ value, currency }: { value: number; currency: string }) {
  return <span className={value < 0 ? "text-success" : undefined}>{formatMilliunitsLtr(value, currency)}</span>;
}

/** The report's panels share one look: a white card with a hairline border. */
function Card({
  id,
  title,
  subtitle,
  children,
}: {
  id: string;
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className="overflow-hidden rounded-xl border border-neutral-200 bg-neutral-0 shadow-sm"
    >
      <header className="px-300 pt-300 pb-200">
        <h2 id={id} className="text-h3 text-neutral-800">
          {title}
        </h2>
        {subtitle && <p className="mt-1 text-body text-neutral-600">{subtitle}</p>}
      </header>
      {children}
    </section>
  );
}

function StatTile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-xl border border-neutral-200 bg-neutral-0 px-300 py-200 shadow-sm">
      <dt className="text-small font-medium text-neutral-600">{label}</dt>
      <dd className="mt-1 text-h2 text-neutral-800">{value}</dd>
      {note && <dd className="text-small text-neutral-600">{note}</dd>}
    </div>
  );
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

/**
 * Spending per month as columns on a value axis with round gridlines and a
 * dashed average line. Hovering or focusing a month shows its amount; the
 * table below carries every figure.
 */
function MonthlyTrend({ report, currency }: { report: SpendingReport; currency: string }) {
  const max = Math.max(0, ...report.monthTotals);
  const ticks = axisTicks(max);
  const top = ticks[ticks.length - 1];
  const at = (value: number) => (top > 0 ? percentOf(value, top) : 0);
  const peak = report.monthTotals.indexOf(max);
  const average = report.averagePerMonth;

  return (
    <Card
      id="spending-trend"
      title="Spending by month"
      subtitle={`Average ${formatMilliunitsLtr(average, currency)} a month`}
    >
      <div className="flex gap-200 px-300 pb-300">
        {/* Value axis */}
        <div aria-hidden className="relative mb-300 h-64 w-12 shrink-0">
          {ticks.map((tick) => (
            <span
              key={tick}
              className="absolute end-0 translate-y-1/2 text-small text-neutral-600"
              style={{ bottom: `${at(tick)}%` }}
            >
              {formatAxisMilliunits(tick, currency)}
            </span>
          ))}
        </div>

        <div className="min-w-0 flex-1">
          <div className="relative h-64">
            {/* Gridlines; the zero line is the baseline */}
            {ticks.map((tick) => (
              <div
                key={tick}
                aria-hidden
                className={`absolute inset-x-0 border-t ${tick === 0 ? "border-neutral-600/40" : "border-neutral-200"}`}
                style={{ bottom: `${at(tick)}%` }}
              />
            ))}

            {average > 0 && (
              <div aria-hidden className="absolute inset-x-0 z-10" style={{ bottom: `${at(average)}%` }}>
                <div className="border-t border-dashed border-neutral-600" />
                <span className="absolute end-0 -translate-y-full bg-neutral-0 ps-1 text-small text-neutral-600">
                  Avg {formatAxisMilliunits(average, currency)}
                </span>
              </div>
            )}

            <ol className="absolute inset-0 flex">
              {report.months.map((month, i) => {
                const value = report.monthTotals[i];
                const height = at(value);
                return (
                  <li
                    key={month}
                    tabIndex={0}
                    aria-label={`${shortMonth(month)}: ${formatMilliunitsLtr(value, currency)}`}
                    className="group relative flex h-full flex-1 items-end justify-center rounded-t-md outline-none hover:bg-neutral-100 focus-visible:bg-neutral-100 focus-visible:ring-2 focus-visible:ring-brand-700"
                  >
                    <div
                      aria-hidden
                      className="relative z-0 w-full max-w-6 rounded-t bg-brand-700 transition-colors group-hover:bg-brand-800"
                      style={{ height: `${height}%` }}
                    />
                    {i === peak && value > 0 && (
                      <span
                        aria-hidden
                        className="absolute left-1/2 -translate-x-1/2 pb-1 text-small font-medium whitespace-nowrap text-neutral-800 group-hover:invisible group-focus-visible:invisible"
                        style={{ bottom: `${height}%` }}
                      >
                        {formatAxisMilliunits(value, currency)}
                      </span>
                    )}
                    <span
                      aria-hidden
                      className="pointer-events-none invisible absolute left-1/2 z-20 mb-100 -translate-x-1/2 rounded-md bg-neutral-800 px-100 py-1 text-small whitespace-nowrap text-neutral-0 shadow-lg group-hover:visible group-focus-visible:visible"
                      style={{ bottom: `${height}%` }}
                    >
                      <span className="block text-neutral-200">{shortMonth(month)}</span>
                      <span className="block font-medium">{formatMilliunitsLtr(value, currency)}</span>
                    </span>
                  </li>
                );
              })}
            </ol>
          </div>

          {/* Month axis */}
          <ol aria-hidden className="mt-100 flex h-200">
            {report.months.map((month, i) => (
              <li key={month} className="flex-1 text-center text-small text-neutral-600">
                {monthName(month)}
                {(i === 0 || month.endsWith("-01")) && (
                  <span className="ms-1 text-neutral-600/70">’{month.slice(2, 4)}</span>
                )}
              </li>
            ))}
          </ol>
        </div>
      </div>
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
