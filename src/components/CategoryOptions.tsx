"use client";

import { useTranslations } from "next-intl";
import { SPLIT_CATEGORY_VALUE } from "@/lib/splitLines";

type CategoryOption = { id: string; name: string };
type GroupOption = { id: string; name: string; categories: CategoryOption[] };

/**
 * The category `<select>`/`<optgroup>` markup shared by TransactionRow's
 * edit mode and NewTransactionRow (see TransactionsTable) - both build the
 * same grouped list of options from `categoryGroups`, differing only in
 * whether the row can be recategorized at all. `disabled` folds in
 * TransactionRow's starting-balance guard (a starting-balance transaction
 * can't be recategorized) as a parameter rather than an assumption baked
 * into the markup, so NewTransactionRow - which has no such guard - can
 * reuse the same component by just not passing it.
 */
export function CategoryOptions({
  groups,
  value,
  onChange,
  disabled = false,
  disabledLabel,
  disabledTitle,
  className,
  splitOption,
  ariaLabel,
}: {
  groups: GroupOption[];
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  disabledLabel?: string;
  disabledTitle?: string;
  className?: string;
  // The label of a "split this transaction" choice (#244), when offered.
  splitOption?: string;
  ariaLabel?: string;
}) {
  const t = useTranslations("budget.uncategorized");
  const uncategorized = t("name");
  if (disabled) {
    return (
      <div className={className + " text-neutral-500"} title={disabledTitle}>
        {disabledLabel ?? uncategorized}
      </div>
    );
  }

  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={className}
      aria-label={ariaLabel}
    >
      <option value="">{uncategorized}</option>
      {splitOption && <option value={SPLIT_CATEGORY_VALUE}>{splitOption}</option>}
      <CategoryOptgroups groups={groups} />
    </select>
  );
}

/** One `<optgroup>` per category group, for any grouped category `<select>`. */
export function CategoryOptgroups({ groups }: { groups: GroupOption[] }) {
  return groups.map((group) => (
    <optgroup key={group.id} label={group.name}>
      {group.categories.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </optgroup>
  ));
}
