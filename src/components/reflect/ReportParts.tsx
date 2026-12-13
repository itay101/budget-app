import type { ReactNode } from "react";
import { formatMilliunitsLtr } from "@/lib/money";
import { monthLabel, parseBudgetMonth } from "@/lib/budgetMonth";
import { roundDiv } from "@/lib/spendingReport";

/** Shared pieces of the Reflect reports (#246), so every report looks alike. */

export function shortMonth(key: string): string {
  return monthLabel(parseBudgetMonth(key)!, "short");
}

/** Just the month's short name ("Jul"), for a chart's month axis. */
export function monthName(key: string): string {
  return parseBudgetMonth(key)!.toLocaleString("en-US", { month: "short", timeZone: "UTC" });
}

/** A bar's length as a whole percent of the largest value; zero for nothing or a negative. */
export function percentOf(value: number, max: number): number {
  return value <= 0 || max <= 0 ? 0 : Math.max(1, roundDiv(value * 100, max));
}

/** An amount; a negative one shows in green (a refund, say, where positive means money out). */
export function Amount({ value, currency }: { value: number; currency: string }) {
  return <span className={value < 0 ? "text-success" : undefined}>{formatMilliunitsLtr(value, currency)}</span>;
}

/** A report panel: a white card with a hairline border. */
export function Card({
  id,
  title,
  subtitle,
  aside,
  children,
}: {
  id: string;
  title: string;
  subtitle?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className="overflow-hidden rounded-xl border border-neutral-200 bg-neutral-0 shadow-sm"
    >
      <header className="flex flex-wrap items-start justify-between gap-200 px-300 pt-300 pb-200">
        <div>
          <h2 id={id} className="text-h3 text-neutral-800">
            {title}
          </h2>
          {subtitle && <p className="mt-1 text-body text-neutral-600">{subtitle}</p>}
        </div>
        {aside}
      </header>
      {children}
    </section>
  );
}

export function StatTile({
  label,
  value,
  note,
  valueClassName = "text-neutral-800",
}: {
  label: string;
  value: string;
  note?: string;
  valueClassName?: string;
}) {
  return (
    <div className="rounded-xl border border-neutral-200 bg-neutral-0 px-300 py-200 shadow-sm">
      <dt className="text-small font-medium text-neutral-600">{label}</dt>
      <dd className={`mt-1 text-h2 ${valueClassName}`}>{value}</dd>
      {note && <dd className="text-small text-neutral-600">{note}</dd>}
    </div>
  );
}

/** A figure cell in a report's month table. */
export const TABLE_CELL = "px-200 py-100 text-end tabular-nums whitespace-nowrap";

/**
 * A month table's header: the row label, a column per month, then the
 * summary columns (Average and Total unless a report names others; none
 * for a report of balances, where a sum means nothing).
 */
export function MonthTableHead({
  months,
  label,
  summaries = ["Average", "Total"],
}: {
  months: string[];
  label: string;
  summaries?: string[];
}) {
  return (
    <thead>
      <tr className="bg-neutral-100 text-neutral-600">
        <th scope="col" className="sticky start-0 bg-neutral-100 px-300 py-100 text-start font-medium">
          {label}
        </th>
        {months.map((month) => (
          <th key={month} scope="col" className={TABLE_CELL + " font-medium"}>
            {shortMonth(month)}
          </th>
        ))}
        {summaries.map((summary, i) => (
          <th
            key={summary}
            scope="col"
            className={TABLE_CELL + (i === 0 ? " border-s border-neutral-200" : "") + " font-medium"}
          >
            {summary}
          </th>
        ))}
      </tr>
    </thead>
  );
}
