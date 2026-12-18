import Link from "next/link";
import { useTranslations } from "next-intl";
import { formatMilliunitsLtr } from "@/lib/money";
import { QUICK_FILTERS, type UnderfundedBanner as BannerCounts } from "@/lib/targetDisplay";
import type { PlanTotals, QuickFilter } from "@/lib/targets";
import { Icon } from "@/components/Icon";

/** `/budget` for a month and quick filter; All leaves `filter` out. */
function budgetHref(month: string, filter: QuickFilter): string {
  return `/budget?month=${month}${filter === "all" ? "" : `&filter=${filter}`}`;
}

/**
 * The Underfunded banner above the budget table (#171): what targets still
 * need this month (hidden categories included, snoozed ones skipped) plus
 * overspending to cover. "Show only these" selects the Underfunded quick
 * filter.
 */
export function UnderfundedBanner({
  totals,
  counts,
  month,
  filter,
  currency,
}: {
  totals: PlanTotals;
  counts: BannerCounts;
  month: string;
  filter: QuickFilter;
  currency: string;
}) {
  const t = useTranslations("budget.underfunded");
  const fmt = (milliunits: number) => formatMilliunitsLtr(milliunits, currency);
  const strong = (chunks: React.ReactNode) => <strong>{chunks}</strong>;
  const short = counts.count > 0 || totals.overspending > 0;

  if (!short) {
    return (
      <div className="flex items-center gap-2 rounded-lg bg-target-funded-bg px-200 py-2 text-body text-target-funded-fg">
        <Icon name="check_circle" />
        <span>{t("allFunded")}</span>
      </div>
    );
  }

  const notes = [
    counts.hidden > 0 && t("hiddenIncluded", { count: counts.hidden }),
    counts.snoozed > 0 && t("snoozedNotCounted", { count: counts.snoozed }),
  ].filter(Boolean);
  const showingUnderfunded = filter === "underfunded";

  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-x-200 gap-y-2 rounded-lg bg-target-underfunded-bg px-200 py-2 text-target-underfunded-fg"
    >
      <Icon name="error" />
      <div className="min-w-0 flex-1 text-body">
        {counts.count > 0 && (
          t.rich("needed", { amount: fmt(totals.needed), count: counts.count, strong })
        )}
        {totals.overspending > 0 && (
          t.rich(counts.count > 0 ? "plusOverspending" : "overspending", {
            amount: fmt(totals.overspending),
            strong,
          })
        )}
        {t("end")}
        {notes.length > 0 && <span className="block text-small opacity-80">{notes.join(" ")}</span>}
      </div>
      {counts.count > 0 && (
        <Link
          href={budgetHref(month, showingUnderfunded ? "all" : "underfunded")}
          className="rounded-sm border border-current px-3 py-1 text-body font-medium hover:bg-neutral-0/50"
        >
          {showingUnderfunded ? t("showAll") : t("showOnlyThese")}
        </Link>
      )}
    </div>
  );
}

/**
 * The quick filters with their counts (#171): All · Snoozed · Underfunded ·
 * Overfunded · Money Available. Links, so the filter lives in the URL next
 * to the month. On phones they scroll in one row. Pill-shaped, with the
 * selected one filled in the brand colour (Mint redesign, #292).
 */
export function QuickFilterBar({
  counts,
  month,
  filter,
}: {
  counts: Record<QuickFilter, number>;
  month: string;
  filter: QuickFilter;
}) {
  const t = useTranslations("budget.quickFilters");
  return (
    <nav aria-label={t("label")} className="-mx-200 overflow-x-auto px-200 pb-1 [scrollbar-width:none] sm:mx-0 sm:px-0">
      <ul className="flex gap-2 sm:flex-wrap">
        {QUICK_FILTERS.map(({ key }) => {
          const active = key === filter;
          return (
            <li key={key} className="shrink-0">
              <Link
                href={budgetHref(month, key)}
                aria-current={active ? "page" : undefined}
                className={
                  "flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-body font-medium " +
                  (active
                    ? "border-brand-700 bg-brand-700 text-neutral-0"
                    : "border-neutral-300 bg-neutral-0 text-neutral-700 hover:border-neutral-400 hover:bg-neutral-50")
                }
              >
                {t(key)}
                <span
                  className={
                    "min-w-6 rounded-full px-1.5 text-center text-small tabular-nums " +
                    (active ? "bg-neutral-0/20" : "bg-neutral-100 text-neutral-600")
                  }
                >
                  {counts[key]}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
