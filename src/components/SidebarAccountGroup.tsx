"use client";

import { useTranslations } from "next-intl";
import { CollapseToggle } from "@/components/CollapseToggle";
import { useCollapsed } from "@/components/useCollapsed";

/**
 * One of the sidebar's account groups (Cash, Credit, Tracking, and Closed
 * accounts), like YNAB's (#410, #422): a chevron folds its accounts away,
 * remembered in this browser, and the accounts line up with the group's
 * title rather than sitting indented under it. Closed shows no total.
 */
export function SidebarAccountGroup({
  group,
  label,
  total,
  totalClassName,
  children,
}: {
  group: string;
  label: string;
  /** The group's formatted total; left out for Closed. */
  total?: string;
  totalClassName?: string;
  children: React.ReactNode;
}) {
  const t = useTranslations("sidebar");
  const [collapsed, toggle] = useCollapsed("accountGroups", group);
  return (
    <section aria-label={label} className="mt-200">
      <div className="flex min-h-8 items-center gap-1 ps-2 pe-3 text-small font-semibold text-neutral-700">
        <CollapseToggle
          collapsed={collapsed}
          onToggle={toggle}
          label={t(collapsed ? "expandGroup" : "collapseGroup", { group: label })}
        />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {total && (
          <span dir="ltr" className={"shrink-0 font-normal " + (totalClassName ?? "")}>
            {total}
          </span>
        )}
      </div>
      {!collapsed && <ul className="space-y-0.5">{children}</ul>}
    </section>
  );
}
