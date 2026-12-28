import { useTranslations } from "next-intl";
import { PageTabs } from "@/components/PageTabs";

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
    <PageTabs
      ariaLabel={t("ariaLabel")}
      active={active}
      query={query}
      tabs={REFLECT_REPORTS.map((report) => ({ ...report, label: t(report.label) }))}
    />
  );
}
