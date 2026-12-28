import Link from "next/link";
import { Icon } from "@/components/Icon";

export type PageTab = { href: string; label: string; icon: string };

/**
 * A row of tabs that are links between sibling pages (Reflect's reports,
 * the Manage page's Users and Invites). The tab whose `href` is `active`
 * is marked as the current page. `query`, when given, is kept on every
 * tab's link.
 */
export function PageTabs({
  tabs,
  active,
  ariaLabel,
  query,
}: {
  tabs: readonly PageTab[];
  active: string;
  ariaLabel: string;
  query?: string;
}) {
  return (
    <nav
      aria-label={ariaLabel}
      className="-mx-200 flex gap-1 overflow-x-auto px-200 shadow-[inset_0_-1px_0_var(--color-neutral-200)] [scrollbar-width:none] sm:mx-0 sm:px-0"
    >
      {tabs.map((tab) => {
        const current = tab.href === active;
        return (
          <Link
            key={tab.href}
            href={query ? `${tab.href}?${query}` : tab.href}
            aria-current={current ? "page" : undefined}
            className={
              "flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-200 py-2.5 text-body font-medium outline-none focus-visible:bg-neutral-100 " +
              (current
                ? "border-brand-700 text-brand-800"
                : "border-transparent text-neutral-600 hover:border-neutral-300 hover:text-neutral-800")
            }
          >
            <Icon name={tab.icon} className="text-[20px]" />
            <span>{tab.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
