import { useTranslations } from "next-intl";
import { formatMilliunitsLtr } from "@/lib/money";
import { signedAxisTicks } from "@/lib/chartAxis";
import { roundDiv } from "@/lib/spendingReport";
import { Gridlines, MonthAxis, ValueAxis, tooltipPlacement } from "@/components/reflect/MonthColumnChart";
import { useMonthFormat } from "@/components/reflect/ReportParts";

const ASSETS = { key: "assets", className: "bg-series-1" } as const;
const DEBTS = { key: "debts", className: "bg-series-2" } as const;

/** The legend: two bar swatches and the net worth line. */
export function NetWorthLegend() {
  const t = useTranslations("reflect.netWorth");
  return (
    <ul className="flex flex-wrap gap-200 text-small text-neutral-800">
      {[ASSETS, DEBTS].map((s) => (
        <li key={s.key} className="flex items-center gap-100">
          <span aria-hidden className={`size-3 rounded-sm ${s.className}`} />
          {t(s.key)}
        </li>
      ))}
      <li className="flex items-center gap-100">
        <span aria-hidden className="relative h-3 w-4">
          <span className="absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2 bg-neutral-800" />
          <span className="absolute top-1/2 left-1/2 size-2 -translate-1/2 rounded-full bg-neutral-800" />
        </span>
        {t("netWorth")}
      </li>
    </ul>
  );
}

/** One figure row in the tooltip, with its swatch. */
function TipRow({ label, value, currency, swatch }: { label: string; value: number; currency: string; swatch: string }) {
  return (
    <span className="flex items-center gap-1">
      <span className={`size-2 ${swatch}`} />
      {label}
      <span className="ms-auto ps-200 font-medium">{formatMilliunitsLtr(value, currency)}</span>
    </span>
  );
}

/**
 * Net Worth by month (#246): assets rise from the zero line, debts hang
 * below it, and a line joins each month's net worth. The axis runs below
 * zero when there are debts. Hovering or focusing a month shows its three
 * figures; the account table carries every number.
 */
export function NetWorthChart({
  months,
  assets,
  debts,
  netWorth,
  currency,
}: {
  months: string[];
  assets: number[];
  /** Zero or negative. */
  debts: number[];
  netWorth: number[];
  currency: string;
}) {
  const ticks = signedAxisTicks(Math.min(...debts, ...netWorth), Math.max(...assets, ...netWorth));
  const low = ticks[0];
  const span = ticks[ticks.length - 1] - low;
  // A value's height on the plot, as a percent with one decimal.
  const at = (value: number) => (span > 0 ? roundDiv((value - low) * 1000, span) / 10 : 0);
  const zero = at(0);
  const points = netWorth.map((value, i) => `${i * 100 + 50},${100 - at(value)}`).join(" ");
  const t = useTranslations("reflect");
  const format = useMonthFormat();
  const figure = (key: "assets" | "debts" | "netWorth", value: number) =>
    t("figure", { label: t(`netWorth.${key}`), amount: formatMilliunitsLtr(value, currency) });

  return (
    <div className="flex gap-200 px-300 pb-300">
      <ValueAxis ticks={ticks} at={at} currency={currency} />

      <div className="min-w-0 flex-1">
        <div className="relative h-64">
          <Gridlines ticks={ticks} at={at} />

          <ol className="absolute inset-0 flex">
            {months.map((month, i) => {
              const top = Math.max(at(assets[i]), at(netWorth[i]), zero);
              return (
                <li
                  key={month}
                  tabIndex={0}
                  aria-label={t("monthFigure", {
                    month: format.short(month),
                    figures: [
                      figure("assets", assets[i]),
                      figure("debts", debts[i]),
                      figure("netWorth", netWorth[i]),
                    ].join(", "),
                  })}
                  className="group relative h-full flex-1 rounded-md outline-none hover:bg-neutral-100 focus-visible:bg-neutral-100 focus-visible:ring-2 focus-visible:ring-brand-700"
                >
                  {assets[i] > 0 && (
                    <div
                      aria-hidden
                      className={`absolute left-1/2 w-full max-w-6 -translate-x-1/2 rounded-t transition-opacity group-hover:opacity-85 ${ASSETS.className}`}
                      style={{ bottom: `${zero}%`, height: `${at(assets[i]) - zero}%` }}
                    />
                  )}
                  {debts[i] < 0 && (
                    <div
                      aria-hidden
                      className={`absolute left-1/2 w-full max-w-6 -translate-x-1/2 rounded-b transition-opacity group-hover:opacity-85 ${DEBTS.className}`}
                      style={{ bottom: `${at(debts[i])}%`, height: `${zero - at(debts[i])}%` }}
                    />
                  )}
                  <span
                    aria-hidden
                    className="absolute left-1/2 z-10 size-2.5 -translate-x-1/2 translate-y-1/2 rounded-full bg-neutral-800 ring-2 ring-neutral-0"
                    style={{ bottom: `${at(netWorth[i])}%` }}
                  />
                  <span
                    aria-hidden
                    className={`pointer-events-none invisible absolute ${tooltipPlacement(i, months.length)} z-20 mb-200 rounded-md bg-neutral-800 px-100 py-1 text-small whitespace-nowrap text-neutral-0 shadow-lg group-hover:visible group-focus-visible:visible`}
                    style={{ bottom: `${top}%` }}
                  >
                    <span className="block text-neutral-200">{format.short(month)}</span>
                    <TipRow label={t("netWorth.assets")} value={assets[i]} currency={currency} swatch={`rounded-sm ${ASSETS.className}`} />
                    <TipRow label={t("netWorth.debts")} value={debts[i]} currency={currency} swatch={`rounded-sm ${DEBTS.className}`} />
                    <span className="mt-1 block border-t border-neutral-600 pt-1">
                      <TipRow label={t("netWorth.netWorth")} value={netWorth[i]} currency={currency} swatch="rounded-full bg-neutral-0" />
                    </span>
                  </span>
                </li>
              );
            })}
          </ol>

          {/* The net worth line; mirrored in right-to-left so it follows the months. */}
          <svg
            aria-hidden
            className="pointer-events-none absolute inset-0 h-full w-full rtl:-scale-x-100"
            viewBox={`0 0 ${months.length * 100} 100`}
            preserveAspectRatio="none"
          >
            <polyline
              points={points}
              fill="none"
              className="stroke-neutral-800"
              strokeWidth={2}
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        </div>

        <MonthAxis months={months} />
      </div>
    </div>
  );
}
