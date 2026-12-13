import Link from "next/link";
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

const chipBase = "cursor-pointer rounded-sm border px-2 py-1 text-small ";
const panelClass = "mt-100 max-h-72 overflow-y-auto rounded-sm border border-neutral-200 bg-neutral-0 p-200";
const fieldClass =
  "mt-1 block rounded-sm border border-neutral-200 px-2 py-1 text-body focus:border-brand-700 focus:outline-hidden focus:ring-1 focus:ring-brand-700";
const checkLabel = "flex items-center gap-100 text-body text-neutral-800";

function chipClass(active: boolean): string {
  return chipBase + (active ? "border-brand-700 bg-brand-700/10 text-brand-700" : "border-neutral-200 text-neutral-600 hover:bg-neutral-100");
}

function PresetLinks({ path, filters }: { path: string; filters: ReflectFilters }) {
  const t = useTranslations("reflect.filters");
  return (
    <nav aria-label={t("dateRange")} className="flex flex-wrap gap-100">
      {REFLECT_PRESETS.map((preset) => {
        const active = filters.preset === preset;
        return (
          <Link
            key={preset}
            href={`${path}?${reflectQuery({ ...filters, preset })}`}
            aria-current={active ? "true" : undefined}
            className={chipClass(active)}
          >
            {t(`presets.${preset}`)}
          </Link>
        );
      })}
    </nav>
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
    <details>
      <summary className={chipClass(custom)}>
        {custom ? t("range", { from: month(filters.from), to: month(filters.to) }) : t("customRange")}
      </summary>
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
    </details>
  );
}

function AccountPicker({ options, picked }: { options: ReflectOptions["accounts"]; picked: Set<string> }) {
  const t = useTranslations("reflect.filters");
  return (
    <details>
      <summary className={chipClass(picked.size > 0)}>{t("accountCount", { count: picked.size })}</summary>
      <fieldset className={panelClass + " space-y-100"}>
        <legend className="sr-only">{t("accounts")}</legend>
        {options.map((account) => (
          <label key={account.id} className={checkLabel}>
            <input type="checkbox" name="account" value={account.id} defaultChecked={picked.has(account.id)} />
            {account.name}
            {account.closed && <span className="text-small text-neutral-600">{t("closed")}</span>}
          </label>
        ))}
      </fieldset>
    </details>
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
    <details>
      <summary className={chipClass(picked.size > 0)}>{t("categoryCount", { count: picked.size })}</summary>
      <fieldset className={panelClass + " space-y-200"}>
        <legend className="sr-only">{t("categories")}</legend>
        <CategoryCheckbox id={REFLECT_UNCATEGORIZED} name={t("uncategorized")} picked={picked} />
        {groups.map((group) => (
          <div key={group.id} role="group" aria-label={group.name} className="space-y-100">
            <p className="text-small font-medium text-neutral-600">{group.name}</p>
            <div className="space-y-100 pl-200">
              {group.categories.map((category) => (
                <CategoryCheckbox key={category.id} id={category.id} name={category.name} picked={picked} />
              ))}
            </div>
          </div>
        ))}
      </fieldset>
    </details>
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
      className="px-100 py-1 text-small text-brand-700 hover:underline"
    >
      {t("clear")}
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
    <form method="get" action={path} className="space-y-200" aria-label={t("ariaLabel")}>
      <PresetLinks path={path} filters={filters} />
      {filters.preset && <input type="hidden" name="range" value={filters.preset} />}
      <div className="flex flex-wrap items-start gap-200">
        <CustomRange filters={filters} />
        {showAccounts && <AccountPicker options={options.accounts} picked={new Set(filters.accountIds)} />}
        {showCategories && <CategoryPicker groups={options.categoryGroups} picked={new Set(filters.categoryIds)} />}
        <button
          type="submit"
          className="rounded-sm bg-brand-700 px-300 py-1 text-small font-medium text-neutral-0 hover:bg-brand-800"
        >
          {t("apply")}
        </button>
        <ClearFilters path={path} filters={filters} showAccounts={showAccounts} showCategories={showCategories} />
      </div>
    </form>
  );
}
