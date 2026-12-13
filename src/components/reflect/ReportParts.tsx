import type { ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { formatMilliunitsLtr } from "@/lib/money";
import { monthLabel, parseBudgetMonth } from "@/lib/budgetMonth";
import { intlLocale, type Locale } from "@/lib/locale";
import { roundDiv } from "@/lib/spendingReport";

/** Shared pieces of the Reflect reports (#246), so every report looks alike. */

/**
 * A report's month keys (`YYYY-MM`) in the reader's language (#199):
 * `short` is "Jul 2026", `long` "July 2026", and `name` just "Jul", for a
 * chart's month axis.
 */
export function useMonthFormat() {
  const locale = intlLocale(useLocale() as Locale);
  const month = (key: string) => parseBudgetMonth(key)!;
  return {
    short: (key: string) => monthLabel(month(key), "short", locale),
    long: (key: string) => monthLabel(month(key), "long", locale),
    name: (key: string) => month(key).toLocaleString(locale, { month: "short", timeZone: "UTC" }),
  };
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
  summaries,
}: {
  months: string[];
  label: string;
  summaries?: string[];
}) {
  const t = useTranslations("reflect.table");
  const format = useMonthFormat();
  const columns = summaries ?? [t("average"), t("total")];
  return (
    <thead>
      <tr className="bg-neutral-100 text-neutral-600">
        <th scope="col" className="sticky start-0 bg-neutral-100 px-300 py-100 text-start font-medium">
          {label}
        </th>
        {months.map((month) => (
          <th key={month} scope="col" className={TABLE_CELL + " font-medium"}>
            {format.short(month)}
          </th>
        ))}
        {columns.map((summary, i) => (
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
