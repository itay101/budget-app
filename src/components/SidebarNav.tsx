"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { Icon } from "@/components/Icon";

const links = [
  { href: "/budget", label: "budget", icon: "account_balance_wallet" },
  { href: "/accounts", label: "accounts", icon: "account_balance" },
  { href: "/reflect", label: "reflect", icon: "bar_chart" },
  { href: "/payees", label: "payees", icon: "group" },
] as const;

/**
 * The sidebar's main navigation (Mint, #293): one icon and label per
 * section, with the current one in a soft teal pill. The icons are
 * decorative, so each link's accessible name stays its label.
 */
export function SidebarNav() {
  const t = useTranslations("nav");
  const pathname = usePathname();

  return (
    <ul className="space-y-0.5">
      {links.map((link) => {
        const active = pathname?.startsWith(link.href);
        return (
          <li key={link.href}>
            <Link
              href={link.href}
              aria-current={active ? "page" : undefined}
              className={
                "flex min-h-10 items-center gap-3 rounded-lg px-3 text-body " +
                (active
                  ? "bg-brand-50 font-semibold text-brand-900"
                  : "font-medium text-neutral-700 hover:bg-neutral-100")
              }
            >
              <Icon
                name={link.icon}
                filled={active}
                className={active ? "text-brand-700" : "text-neutral-500"}
              />
              {t(link.label)}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
