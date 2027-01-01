import Link from "next/link";
import { useTranslations } from "next-intl";
import { QUICK_FILTERS } from "@/lib/targetDisplay";
import type { QuickFilter } from "@/lib/targets";

/** `/budget` for a month and quick filter; All leaves `filter` out. */
function budgetHref(month: string, filter: QuickFilter): string {
  return `/budget?month=${month}${filter === "all" ? "" : `&filter=${filter}`}`;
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
