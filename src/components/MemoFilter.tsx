"use client";

import { useTranslations } from "next-intl";
import { Icon } from "@/components/Icon";

/**
 * Free-text filter shown above the transactions table (see
 * TransactionsTable, ticket #22), alongside the date, category, and
 * flow filters. Matches case-insensitively against a transaction's memo
 * or payee name - the actual substring match happens in
 * TransactionsTable, this just owns the input.
 */
export function MemoFilter({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const t = useTranslations("filters");
  const hasFilter = value !== "";

  return (
    <div className="relative">
      <Icon
        name="search"
        className="pointer-events-none absolute start-2 top-1/2 -translate-y-1/2 text-[1.1em] text-inherit"
      />
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={t("memoPlaceholder")}
        aria-label={t("memoLabel")}
        className={
          "w-60 max-w-full rounded-sm border py-1 ps-8 pe-6 text-small placeholder:text-neutral-400 focus:outline-hidden " +
          (hasFilter
            ? "border-brand-700 bg-brand-700/10 text-brand-700"
            : "border-neutral-200 text-neutral-600 hover:bg-neutral-100")
        }
      />
      {hasFilter && (
        <button
          type="button"
          onClick={() => onChange("")}
          title={t("clearSearch")}
          className="absolute end-1 top-1/2 -translate-y-1/2 rounded-sm p-0.5 text-inherit hover:bg-neutral-0/50"
        >
          <Icon name="close" className="text-[1.1em]" label={t("clearSearch")} />
        </button>
      )}
    </div>
  );
}
