import Link from "next/link";
import { useTranslations } from "next-intl";

/** The Reflect reports (#246). Each new report adds its tab here, and its name to `reflect.tabs`. */
const REFLECT_REPORTS = [
  { href: "/reflect/spending", label: "spending" },
  { href: "/reflect/income-expense", label: "incomeExpense" },
  { href: "/reflect/net-worth", label: "netWorth" },
  { href: "/reflect/age-of-money", label: "ageOfMoney" },
] as const;

/** The top of every Reflect report: the heading and the tabs. */
export function ReflectHeader({ active, query }: { active: string; query: string }) {
  const t = useTranslations("nav");
  return (
    <>
      <h1 className="text-h2 text-neutral-800 sm:text-h1">{t("reflect")}</h1>
      <ReflectTabs active={active} query={query} />
    </>
  );
}

/**
 * Tabs between the Reflect reports. `query` is the current filters'
 * query string, so switching report keeps the same range, accounts and
 * categories.
 */
function ReflectTabs({ active, query }: { active: string; query: string }) {
  const t = useTranslations("reflect.tabs");
  return (
    <nav aria-label={t("ariaLabel")} className="flex gap-100 border-b border-neutral-200">
      {REFLECT_REPORTS.map((report) => {
        const current = report.href === active;
        return (
          <Link
            key={report.href}
            href={`${report.href}?${query}`}
            aria-current={current ? "page" : undefined}
            className={
              "-mb-px border-b-2 px-200 py-100 text-body font-medium " +
              (current
                ? "border-brand-700 text-brand-700"
                : "border-transparent text-neutral-600 hover:text-neutral-800")
            }
          >
            {t(report.label)}
          </Link>
        );
      })}
    </nav>
  );
}
