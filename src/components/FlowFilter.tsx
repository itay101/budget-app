"use client";

import { useTranslations } from "next-intl";

export type FlowFilterValue = "all" | "inflow" | "outflow";

const OPTIONS: FlowFilterValue[] = ["all", "inflow", "outflow"];

/**
 * The Inflow/Outflow filter shown above the transactions table (see
 * TransactionsTable, ticket #21). Unlike DateRangeFilter/CategoryFilter
 * this has no sub-fields worth hiding behind a popover - it's a plain
 * three-way segmented toggle, "All" being the default/unfiltered state.
 */
export function FlowFilter({
  value,
  onChange,
}: {
  value: FlowFilterValue;
  onChange: (value: FlowFilterValue) => void;
}) {
  const t = useTranslations("filters");
  return (
    <div
      role="group"
      aria-label={t("flowLabel")}
      className="flex overflow-hidden rounded-sm border border-neutral-200 text-small"
    >
      {OPTIONS.map((option, i) => (
        <button
          key={option}
          type="button"
          onClick={() => onChange(option)}
          aria-pressed={value === option}
          className={
            "px-2 py-1 " +
            (i > 0 ? "border-s border-neutral-200 " : "") +
            (value === option
              ? "bg-brand-700 text-white"
              : "text-neutral-600 hover:bg-neutral-100")
          }
        >
          {t(`flow.${option}`)}
        </button>
      ))}
    </div>
  );
}
