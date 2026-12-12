"use client";

import { useTranslations } from "next-intl";
import { Icon } from "@/components/Icon";
import { CategoryOptgroups } from "@/components/CategoryOptions";
// The canonical definition lives in @/lib/transactionFilters since it's
// also used to build the server-side `where` clause (#24).
import { UNCATEGORIZED } from "@/lib/transactionFilters";

type CategoryOption = { id: string; name: string };
type GroupOption = { id: string; name: string; categories: CategoryOption[] };

/**
 * The category-filter dropdown shown above the transactions table (see
 * TransactionsTable), next to DateRangeFilter. Reuses the same grouped
 * category-group data the per-row category <select> is built from
 * (`categoryGroups`, from getTransactionEditOptions) so the filter's
 * options always match what's actually assignable.
 */
export function CategoryFilter({
  categoryGroups,
  value,
  onChange,
}: {
  categoryGroups: GroupOption[];
  value: string;
  onChange: (value: string) => void;
}) {
  const t = useTranslations();
  const hasFilter = value !== "";

  return (
    <div className="relative">
      <Icon
        name="sell"
        className="pointer-events-none absolute start-2 top-1/2 -translate-y-1/2 text-[1.1em] text-inherit"
      />
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={t("filters.categoryLabel")}
        className={
          "appearance-none rounded-sm border py-1 ps-8 pe-6 text-small " +
          (hasFilter
            ? "border-brand-700 bg-brand-700/10 text-brand-700"
            : "border-neutral-200 text-neutral-600 hover:bg-neutral-100")
        }
      >
        <option value="">{t("filters.allCategories")}</option>
        <option value={UNCATEGORIZED}>{t("budget.uncategorized.name")}</option>
        <CategoryOptgroups groups={categoryGroups} />
      </select>
      <Icon
        name="expand_more"
        className="pointer-events-none absolute end-1 top-1/2 -translate-y-1/2 text-[1.1em] text-inherit"
      />
    </div>
  );
}
