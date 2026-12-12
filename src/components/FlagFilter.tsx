"use client";

import { Icon } from "@/components/Icon";
import { useTranslations } from "next-intl";
import { useFlagLabel, useTransactionFlags } from "@/components/TransactionFlags";
import { FLAG_COLORS } from "@/lib/flags";
import type { FlagFilterValue } from "@/lib/transactionFilters";

/**
 * The flag filter above the transactions table (#245): All / Flagged /
 * Unflagged / one color, each color listed under the Budget's name for it.
 * Renders nothing outside a TransactionFlagsProvider.
 */
export function FlagFilter({
  value,
  onChange,
}: {
  value: FlagFilterValue;
  onChange: (value: FlagFilterValue) => void;
}) {
  const t = useTranslations("filters");
  const flagLabel = useFlagLabel();
  const flags = useTransactionFlags();
  if (!flags) return null;
  const hasFilter = value !== "";

  return (
    <div className="relative">
      <Icon
        name="flag"
        className="pointer-events-none absolute start-2 top-1/2 -translate-y-1/2 text-[1.1em] text-inherit"
      />
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as FlagFilterValue)}
        aria-label={t("flagLabel")}
        className={
          "appearance-none rounded-sm border py-1 ps-8 pe-6 text-small " +
          (hasFilter
            ? "border-brand-700 bg-brand-700/10 text-brand-700"
            : "border-neutral-200 text-neutral-600 hover:bg-neutral-100")
        }
      >
        <option value="">{t("allFlags")}</option>
        <option value="flagged">{t("flagged")}</option>
        <option value="unflagged">{t("unflagged")}</option>
        {FLAG_COLORS.map((color) => (
          <option key={color} value={color}>
            {flagLabel(color, flags.flagNames)}
          </option>
        ))}
      </select>
      <Icon
        name="expand_more"
        className="pointer-events-none absolute end-1 top-1/2 -translate-y-1/2 text-[1.1em] text-inherit"
      />
    </div>
  );
}
