import { axisTicks } from "@/lib/chartAxis";
import { Gridlines, MonthAxis, tooltipPlacement } from "@/components/reflect/MonthColumnChart";
import { percentOf, shortMonth } from "@/components/reflect/ReportParts";

/** An age in whole days: "1 day", "23 days". */
export function formatDays(days: number): string {
  const whole = Math.round(days);
  return `${whole} ${whole === 1 ? "day" : "days"}`;
}

/**
 * formatDays inside a left-to-right isolate, for showing on the page. In a
 * right-to-left layout the bare text would read "days 6".
 */
export function daysLabel(days: number): string {
  return `\u2066${formatDays(days)}\u2069`;
}

/**
 * Round day ticks for the value axis. axisTicks works in thousandths of a
 * unit, so a day is passed in as 1,000 and the ticks come back the same way.
 */
export function dayTicks(maxDays: number): number[] {
  return axisTicks(Math.ceil(Math.max(0, maxDays)) * 1_000).map((tick) => tick / 1_000);
}

const NOT_YET = "Not enough outflows yet";

/**
 * Age of Money at the end of each month, one column per month on a day
 * axis. A month before there's enough to tell draws no column. The last
 * month is labelled; hovering or focusing a month shows its figure.
 */
export function AgeOfMoneyChart({ months, ages }: { months: string[]; ages: (number | null)[] }) {
  const max = Math.max(0, ...ages.map((age) => age ?? 0));
  const ticks = dayTicks(max);
  const top = ticks[ticks.length - 1];
  const at = (days: number) => (top > 0 ? percentOf(Math.round(days * 10), top * 10) : 0);
  const last = months.length - 1;

  return (
    <div className="flex gap-200 px-300 pb-300">
      <div aria-hidden className="relative mb-300 h-64 w-12 shrink-0">
        {ticks.map((tick) => (
          <span
            key={tick}
            className="absolute end-0 translate-y-1/2 text-small whitespace-nowrap text-neutral-600"
            style={{ bottom: `${at(tick)}%` }}
          >
            {tick}d
          </span>
        ))}
      </div>

      <div className="min-w-0 flex-1">
        <div className="relative h-64">
          <Gridlines ticks={ticks} at={at} />
          <ol className="absolute inset-0 flex">
            {months.map((month, i) => {
              const age = ages[i];
              const label = age === null ? NOT_YET : daysLabel(age);
              const barTop = age === null ? 0 : at(age);
              return (
                <li
                  key={month}
                  tabIndex={0}
                  aria-label={`${shortMonth(month)}: ${label}`}
                  className="group relative flex h-full flex-1 items-end justify-center rounded-t-md outline-none hover:bg-neutral-100 focus-visible:bg-neutral-100 focus-visible:ring-2 focus-visible:ring-brand-700"
                >
                  {age !== null && (
                    <div
                      aria-hidden
                      className="w-full max-w-6 rounded-t bg-series-1 transition-opacity group-hover:opacity-85"
                      style={{ height: `${barTop}%` }}
                    />
                  )}
                  {i === last && age !== null && (
                    <span
                      aria-hidden
                      className="absolute left-1/2 -translate-x-1/2 pb-1 text-small font-medium whitespace-nowrap text-neutral-800 group-hover:invisible group-focus-visible:invisible"
                      style={{ bottom: `${barTop}%` }}
                    >
                      {daysLabel(age)}
                    </span>
                  )}
                  <span
                    aria-hidden
                    className={`pointer-events-none invisible absolute ${tooltipPlacement(i, months.length)} z-20 mb-100 rounded-md bg-neutral-800 px-100 py-1 text-small whitespace-nowrap text-neutral-0 shadow-lg group-hover:visible group-focus-visible:visible`}
                    style={{ bottom: `${barTop}%` }}
                  >
                    <span className="block text-neutral-200">{shortMonth(month)}</span>
                    <span className="block font-medium">{label}</span>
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
