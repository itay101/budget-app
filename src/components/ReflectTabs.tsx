import Link from "next/link";

/** The Reflect reports (#246). Each new report adds its tab here. */
const REFLECT_REPORTS = [
  { href: "/reflect/spending", label: "Spending" },
  { href: "/reflect/income-expense", label: "Income vs Expense" },
  { href: "/reflect/net-worth", label: "Net Worth" },
  { href: "/reflect/age-of-money", label: "Age of Money" },
] as const;

/**
 * Tabs between the Reflect reports. `query` is the current filters'
 * query string, so switching report keeps the same range, accounts and
 * categories.
 */
export function ReflectTabs({ active, query }: { active: string; query: string }) {
  return (
    <nav aria-label="Reports" className="flex gap-100 border-b border-neutral-200">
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
            {report.label}
          </Link>
        );
      })}
    </nav>
  );
}
