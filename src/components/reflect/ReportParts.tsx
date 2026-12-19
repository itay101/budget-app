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

/** How a zero in a report's month table reads: quietly, so the months with money stand out. */
export const ZERO_AMOUNT = "text-neutral-500";

/**
 * An amount; a negative one shows in green (a refund, say, where positive
 * means money out), and a zero reads quietly, so the months with money in
 * them stand out (Mint, #305).
 */
export function Amount({ value, currency }: { value: number; currency: string }) {
  const tone = value < 0 ? "text-success" : value === 0 ? ZERO_AMOUNT : undefined;
  return <span className={tone}>{formatMilliunitsLtr(value, currency)}</span>;
}

/**
 * A month table that scrolls sideways on a phone. The scroll area takes
 * keyboard focus and is named after its card's title, so someone without a
 * mouse can scroll it with the arrow keys and a screen reader says what it
 * is (axe's scrollable-region-focusable).
 */
export function ScrollableTable({ labelledBy, children }: { labelledBy: string; children: ReactNode }) {
  return (
    <div
      role="region"
      aria-labelledby={labelledBy}
      tabIndex={0}
      className="overflow-x-auto border-t border-neutral-200 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-700"
    >
      {children}
    </div>
  );
}

/** A report panel: a flat white card with a hairline border, like the budget screen's. */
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
      className="overflow-hidden rounded-xl border border-neutral-200 bg-neutral-0"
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
    <div className="min-w-0 rounded-xl border border-neutral-200 bg-neutral-0 px-200 py-3 sm:px-300 sm:py-200">
      <dt className="text-small font-medium text-neutral-500">{label}</dt>
      <dd className={`mt-1 truncate text-h3 tabular-nums sm:text-h2 ${valueClassName}`}>{value}</dd>
      {note && <dd className="mt-0.5 text-small text-neutral-500">{note}</dd>}
    </div>
  );
}

/**
 * The stat tiles' grid on a phone: two to a row, with a lone last tile
 * taking the whole row, so three or four tiles don't stack into a tall
 * column (#307). Each report adds its own `sm:`/`lg:` columns.
 */
export const STAT_GRID =
  "grid grid-cols-2 gap-100 sm:gap-200 [&>:last-child:nth-child(odd)]:col-span-2 sm:[&>:last-child:nth-child(odd)]:col-span-1";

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
      <tr className="bg-neutral-50 text-neutral-500">
        <th scope="col" className="sticky start-0 bg-neutral-50 px-300 py-100 text-start font-medium">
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
