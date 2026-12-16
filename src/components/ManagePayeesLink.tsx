import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Icon } from "@/components/Icon";

/** The register's way to the Payees page (#274, ADR 0020). */
export async function ManagePayeesLink() {
  const t = await getTranslations("payees");
  return (
    <Link
      href="/payees"
      className="flex w-fit items-center gap-0.5 rounded-sm px-1.5 py-1 text-small font-medium text-brand-700 hover:bg-brand-700/10"
    >
      <Icon name="storefront" /> {t("manageLink")}
    </Link>
  );
}
