import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { formatMilliunitsLtr } from "@/lib/money";
import { axisTicks, formatAxisMilliunits } from "@/lib/chartAxis";
import { percentOf, useMonthFormat } from "@/components/reflect/ReportParts";

export type ChartSeries = {
  label: string;
  /** One value per month, in milliunits. A negative value draws no bar. */
  values: number[];
  /** Tailwind background class for the bars and the legend swatch. */
  barClassName: string;
};

/** The legend for a chart with two or more series. */
export function ChartLegend({ series }: { series: ChartSeries[] }) {
  return (
    <ul className="flex flex-wrap gap-200 text-small text-neutral-800">
      {series.map((s) => (
        <li key={s.label} className="flex items-center gap-100">
          <span aria-hidden className={`size-3 rounded-sm ${s.barClassName}`} />
          {s.label}
        </li>
      ))}
    </ul>
  );
}

type AxisProps = { ticks: number[]; at: (value: number) => number };

/** Tick labels down the start of a chart; `at` places a value as a percent of the plot's height. */
export function ValueAxis({ ticks, at, currency }: AxisProps & { currency: string }) {
  return (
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
  );
}

/** Hairline gridlines at each tick; the zero line is the baseline. */
export function Gridlines({ ticks, at }: AxisProps) {
  return ticks.map((tick) => (
    <div
      key={tick}
      aria-hidden
      className={`absolute inset-x-0 border-t ${tick === 0 ? "border-neutral-600/40" : "border-neutral-200"}`}
      style={{ bottom: `${at(tick)}%` }}
    />
  ));
}

/**
 * Where a month's tooltip sits: centred over its column, but held inside
 * the plot at the first and last month so the card's edge doesn't cut it
 * off. Logical sides, so it holds in right-to-left too.
 */
export function tooltipPlacement(index: number, count: number): string {
  if (count > 1 && index === 0) return "start-0";
  if (count > 1 && index === count - 1) return "end-0";
  return "left-1/2 -translate-x-1/2";
}

/** Month names under the plot, with ’YY on the first month and on each January. */
export function MonthAxis({ months }: { months: string[] }) {
  const format = useMonthFormat();
  return (
    <ol aria-hidden className="mt-100 flex h-200">
      {months.map((month, i) => (
        <li key={month} className="flex-1 text-center text-small text-neutral-600">
          {format.name(month)}
          {(i === 0 || month.endsWith("-01")) && <span className="ms-1 text-neutral-600/70">’{month.slice(2, 4)}</span>}
        </li>
      ))}
    </ol>
  );
}

/**
 * Columns per month on a value axis with round gridlines, for the Reflect
 * reports (#246). Two or more series sit side by side in each month. An
 * optional dashed reference line (an average, say) is named at its end.
 * With one series, the highest month is labelled. Hovering or focusing a
 * month shows its figures; each report's table carries every number.
 */
export function MonthColumnChart({
  months,
  series,
  currency,
  reference,
  tooltipFooter,
}: {
  months: string[];
  series: ChartSeries[];
  currency: string;
  reference?: { label: string; value: number };
  tooltipFooter?: (monthIndex: number) => ReactNode;
}) {
  const max = Math.max(0, ...series.flatMap((s) => s.values));
  const ticks = axisTicks(max);
  const top = ticks[ticks.length - 1];
  const at = (value: number) => (top > 0 ? percentOf(value, top) : 0);
  const single = series.length === 1;
  const peak = single ? series[0].values.indexOf(max) : -1;
  const tallest = (i: number) => Math.max(0, ...series.map((s) => s.values[i]));
  const t = useTranslations("reflect");
  const format = useMonthFormat();

  return (
    <div className="flex gap-200 px-300 pb-300">
      <ValueAxis ticks={ticks} at={at} currency={currency} />

      <div className="min-w-0 flex-1">
        <div className="relative h-64">
          <Gridlines ticks={ticks} at={at} />

          {reference && reference.value > 0 && (
            <div aria-hidden className="absolute inset-x-0 z-10" style={{ bottom: `${at(reference.value)}%` }}>
              <div className="border-t border-dashed border-neutral-600" />
              <span className="absolute end-0 -translate-y-full bg-neutral-0 ps-1 text-small text-neutral-600">
                {reference.label} {formatAxisMilliunits(reference.value, currency)}
              </span>
            </div>
          )}

          <ol className="absolute inset-0 flex">
            {months.map((month, i) => {
              const barTop = at(tallest(i));
              const figures = series.map((s) =>
                t("figure", { label: s.label, amount: formatMilliunitsLtr(s.values[i], currency) }),
              );
              return (
                <li
                  key={month}
                  tabIndex={0}
                  aria-label={t("monthFigure", {
                    month: format.short(month),
                    figures: single ? formatMilliunitsLtr(series[0].values[i], currency) : figures.join(", "),
                  })}
                  className="group relative flex h-full flex-1 items-end justify-center gap-0.5 rounded-t-md outline-none hover:bg-neutral-100 focus-visible:bg-neutral-100 focus-visible:ring-2 focus-visible:ring-brand-700"
                >
                  {series.map((s) => (
                    <div
                      key={s.label}
                      aria-hidden
                      className={`relative z-0 w-full max-w-6 rounded-t transition-opacity group-hover:opacity-85 ${s.barClassName}`}
                      style={{ height: `${at(s.values[i])}%` }}
                    />
                  ))}
                  {i === peak && max > 0 && (
                    <span
                      aria-hidden
                      className="absolute left-1/2 -translate-x-1/2 pb-1 text-small font-medium whitespace-nowrap text-neutral-800 group-hover:invisible group-focus-visible:invisible"
                      style={{ bottom: `${barTop}%` }}
                    >
                      {formatAxisMilliunits(max, currency)}
                    </span>
                  )}
                  <span
                    aria-hidden
                    className={`pointer-events-none invisible absolute ${tooltipPlacement(i, months.length)} z-20 mb-100 rounded-md bg-neutral-800 px-100 py-1 text-small whitespace-nowrap text-neutral-0 shadow-lg group-hover:visible group-focus-visible:visible`}
                    style={{ bottom: `${barTop}%` }}
                  >
                    <span className="block text-neutral-200">{format.short(month)}</span>
                    {single ? (
                      <span className="block font-medium">{formatMilliunitsLtr(series[0].values[i], currency)}</span>
                    ) : (
                      series.map((s) => (
                        <span key={s.label} className="flex items-center gap-1">
                          <span className={`size-2 rounded-sm ${s.barClassName}`} />
                          {s.label}
                          <span className="ms-auto ps-200 font-medium">{formatMilliunitsLtr(s.values[i], currency)}</span>
                        </span>
                      ))
                    )}
                    {tooltipFooter?.(i)}
                  </span>
                </li>
              );
            })}
          </ol>
        </div>

        <MonthAxis months={months} />
      </div>
    </div>
  );
}
