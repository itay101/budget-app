import Link from "next/link";
import type { ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { formatBudgetMonth, monthLabel } from "@/lib/budgetMonth";
import { intlLocale, type Locale } from "@/lib/locale";
import {
  REFLECT_PRESETS,
  REFLECT_UNCATEGORIZED,
  reflectQuery,
  type ReflectFilters,
} from "@/lib/reflectFilters";
import type { ReflectOptions } from "@/lib/reflect";
import { Icon } from "@/components/Icon";
import { CloseFilterPanels } from "@/components/reflect/CloseFilterPanels";

const panelClass =
  "absolute start-0 top-full z-30 mt-2 max-h-80 w-72 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-xl border border-neutral-200 bg-neutral-0 p-200 shadow-lg";
const fieldClass =
  "mt-1 block rounded-md border border-neutral-300 px-2 py-1 text-body focus:border-brand-700 focus:outline-hidden focus:ring-1 focus:ring-brand-700";
const checkLabel = "flex items-center gap-100 rounded-md px-1 py-0.5 text-body text-neutral-800 hover:bg-neutral-50";

/**
 * A filter chip that opens a floating panel: a native <details>, so it
 * works without JavaScript. Mint pill with an icon and an open/close
 * arrow in place of the browser's triangle. The chips share one `name`,
 * so opening one closes the others.
 */
function FilterChip({
  icon,
  label,
  active,
  children,
}: {
  icon: string;
  label: string;
  active: boolean;
  children: ReactNode;
}) {
  return (
    <details name="reflect-filter" className="group/chip relative">
      <summary
        className={
          "flex min-h-9 cursor-pointer list-none items-center gap-1.5 whitespace-nowrap rounded-full border ps-3 pe-2 text-small font-medium outline-none focus-visible:ring-2 focus-visible:ring-brand-700 [&::-webkit-details-marker]:hidden " +
          (active
            ? "border-brand-700 bg-brand-50 text-brand-800"
            : "border-neutral-300 bg-neutral-0 text-neutral-700 hover:border-neutral-400 hover:bg-neutral-50")
        }
      >
        <Icon name={icon} className="text-[18px]" />
        <span>{label}</span>
        <Icon name="expand_more" className="text-[18px] transition-transform group-open/chip:rotate-180" />
      </summary>
      {children}
    </details>
  );
}

/** The date presets as one segmented control; on a phone it scrolls sideways. */
function PresetLinks({ path, filters }: { path: string; filters: ReflectFilters }) {
  const t = useTranslations("reflect.filters");
  return (
    <div className="-mx-200 overflow-x-auto px-200 sm:mx-0 sm:px-0">
      <nav aria-label={t("dateRange")} className="flex w-max gap-1 rounded-full bg-neutral-200/60 p-1">
        {REFLECT_PRESETS.map((preset) => {
          const active = filters.preset === preset;
          return (
            <Link
              key={preset}
              href={`${path}?${reflectQuery({ ...filters, preset })}`}
              aria-current={active ? "true" : undefined}
              className={
                "whitespace-nowrap rounded-full px-3 py-1.5 text-small font-medium outline-none focus-visible:ring-2 focus-visible:ring-brand-700 " +
                (active ? "bg-neutral-0 text-brand-800 shadow-sm" : "text-neutral-600 hover:text-neutral-800")
              }
            >
              {t(`presets.${preset}`)}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

/**
 * The custom range's month fields. They're filled in only while a custom
 * range is showing; left empty, the form keeps the preset, since
 * parseReflectFilters needs both months to switch to a custom range.
 */
function CustomRange({ filters }: { filters: ReflectFilters }) {
  const custom = filters.preset === null;
  const value = (month: Date) => (custom ? formatBudgetMonth(month) : "");
  const t = useTranslations("reflect.filters");
  const locale = intlLocale(useLocale() as Locale);
  const month = (date: Date) => monthLabel(date, "short", locale);
  return (
    <FilterChip
      icon="calendar_month"
      label={custom ? t("range", { from: month(filters.from), to: month(filters.to) }) : t("customRange")}
      active={custom}
    >
      <div className={panelClass + " flex flex-wrap gap-200"}>
        <label className="text-small text-neutral-600">
          {t("from")}
          <input type="month" name="from" defaultValue={value(filters.from)} className={fieldClass} />
        </label>
        <label className="text-small text-neutral-600">
          {t("to")}
          <input type="month" name="to" defaultValue={value(filters.to)} className={fieldClass} />
        </label>
      </div>
    </FilterChip>
  );
}

function AccountPicker({ options, picked }: { options: ReflectOptions["accounts"]; picked: Set<string> }) {
  const t = useTranslations("reflect.filters");
  return (
    <FilterChip icon="account_balance" label={t("accountCount", { count: picked.size })} active={picked.size > 0}>
      <fieldset className={panelClass + " space-y-1"}>
        <legend className="sr-only">{t("accounts")}</legend>
        {options.map((account) => (
          <label key={account.id} className={checkLabel}>
            <input type="checkbox" name="account" value={account.id} defaultChecked={picked.has(account.id)} />
            {account.name}
            {account.closed && <span className="text-small text-neutral-600">{t("closed")}</span>}
          </label>
        ))}
      </fieldset>
    </FilterChip>
  );
}

function CategoryCheckbox({ id, name, picked }: { id: string; name: string; picked: Set<string> }) {
  return (
    <label className={checkLabel}>
      <input type="checkbox" name="category" value={id} defaultChecked={picked.has(id)} />
      {name}
    </label>
  );
}

function CategoryPicker({ groups, picked }: { groups: ReflectOptions["categoryGroups"]; picked: Set<string> }) {
  const t = useTranslations("reflect.filters");
  return (
    <FilterChip icon="sell" label={t("categoryCount", { count: picked.size })} active={picked.size > 0}>
      <fieldset className={panelClass + " space-y-200"}>
        <legend className="sr-only">{t("categories")}</legend>
        <CategoryCheckbox id={REFLECT_UNCATEGORIZED} name={t("uncategorized")} picked={picked} />
        {groups.map((group) => (
          <div key={group.id} role="group" aria-label={group.name} className="space-y-100">
            <p className="px-1 text-small font-medium text-neutral-500">{group.name}</p>
            <div className="space-y-1 ps-200">
              {group.categories.map((category) => (
                <CategoryCheckbox key={category.id} id={category.id} name={category.name} picked={picked} />
              ))}
            </div>
          </div>
        ))}
      </fieldset>
    </FilterChip>
  );
}

function ClearFilters({
  path,
  filters,
  showAccounts,
  showCategories,
}: {
  path: string;
  filters: ReflectFilters;
  showAccounts: boolean;
  showCategories: boolean;
}) {
  const t = useTranslations("reflect.filters");
  // A hidden filter (categories on Net Worth, both on Age of Money) doesn't count as one to clear.
  if ((showAccounts ? filters.accountIds.length : 0) + (showCategories ? filters.categoryIds.length : 0) === 0) {
    return null;
  }
  return (
    <Link
      href={`${path}?${reflectQuery({ ...filters, accountIds: [], categoryIds: [] })}`}
      className="flex min-h-9 items-center gap-1 rounded-full px-2 text-small font-medium text-brand-700 hover:bg-brand-50"
    >
      <Icon name="close" className="text-[18px]" />
      <span>{t("clear")}</span>
    </Link>
  );
}

/**
 * The filter bar every Reflect report shares (#246). It's a plain GET
 * form, so it works without client code: preset links keep the chosen
 * accounts and categories, and Apply submits a custom range and the
 * checkbox lists. No box ticked means every account or category.
 */
export function ReflectFilterBar({
  path,
  filters,
  options,
  showAccounts = true,
  showCategories = true,
}: {
  path: string;
  filters: ReflectFilters;
  options: ReflectOptions;
  /** False for a report the account filter doesn't apply to (Age of Money). */
  showAccounts?: boolean;
  /** False for a report the category filter doesn't apply to (Net Worth, Age of Money). */
  showCategories?: boolean;
}) {
  const t = useTranslations("reflect.filters");
  return (
    <form
      method="get"
      action={path}
      className="flex flex-col gap-200 xl:flex-row xl:items-center"
      aria-label={t("ariaLabel")}
    >
      <CloseFilterPanels />
      <PresetLinks path={path} filters={filters} />
      {filters.preset && <input type="hidden" name="range" value={filters.preset} />}
      <div className="flex flex-wrap items-center gap-2">
        <CustomRange filters={filters} />
        {showAccounts && <AccountPicker options={options.accounts} picked={new Set(filters.accountIds)} />}
        {showCategories && <CategoryPicker groups={options.categoryGroups} picked={new Set(filters.categoryIds)} />}
        <button
          type="submit"
          className="min-h-9 rounded-full bg-brand-700 px-4 text-small font-medium text-neutral-0 hover:bg-brand-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700"
        >
          {t("apply")}
        </button>
        <ClearFilters path={path} filters={filters} showAccounts={showAccounts} showCategories={showCategories} />
      </div>
    </form>
  );
}
