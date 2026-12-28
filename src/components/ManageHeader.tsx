import { useTranslations } from "next-intl";
import { PageTabs } from "@/components/PageTabs";

/** The Manage page's tabs (#358). Only the App Admin sees the page. */
const MANAGE_TABS = [
  { href: "/manage/users", label: "users", icon: "group" },
  { href: "/manage/invites", label: "invites", icon: "person_add" },
] as const;

/** The top of every Manage tab: the heading and the tabs. */
export function ManageHeader({ active }: { active: (typeof MANAGE_TABS)[number]["href"] }) {
  const t = useTranslations("manage");
  return (
    <>
      <h1 className="text-h2 text-neutral-800 sm:text-h1">{t("title")}</h1>
      <PageTabs
        ariaLabel={t("tabs.ariaLabel")}
        active={active}
        tabs={MANAGE_TABS.map((tab) => ({ ...tab, label: t(`tabs.${tab.label}`) }))}
      />
    </>
  );
}
