import Link from "next/link";
import { useTranslations } from "next-intl";
import { Icon } from "@/components/Icon";

/** The Reflect reports (#246). Each new report adds its tab here, and its name to `reflect.tabs`. */
const REFLECT_REPORTS = [
  { href: "/reflect/spending", label: "spending", icon: "donut_small" },
  { href: "/reflect/income-expense", label: "incomeExpense", icon: "swap_vert" },
  { href: "/reflect/net-worth", label: "netWorth", icon: "trending_up" },
  { href: "/reflect/age-of-money", label: "ageOfMoney", icon: "hourglass_top" },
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
    <nav
      aria-label={t("ariaLabel")}
      className="-mx-200 flex gap-1 overflow-x-auto px-200 shadow-[inset_0_-1px_0_var(--color-neutral-200)] [scrollbar-width:none] sm:mx-0 sm:px-0"
    >
      {REFLECT_REPORTS.map((report) => {
        const current = report.href === active;
        return (
          <Link
            key={report.href}
            href={`${report.href}?${query}`}
            aria-current={current ? "page" : undefined}
            className={
              "flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-200 py-2.5 text-body font-medium outline-none focus-visible:bg-neutral-100 " +
              (current
                ? "border-brand-700 text-brand-800"
                : "border-transparent text-neutral-600 hover:border-neutral-300 hover:text-neutral-800")
            }
          >
            <Icon name={report.icon} className="text-[20px]" />
            <span>{t(report.label)}</span>
          </Link>
        );
      })}
    </nav>
  );
}
