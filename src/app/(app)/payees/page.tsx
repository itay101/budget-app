import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { getCurrentBudget } from "@/lib/budget";
import { loadPayeesView } from "@/lib/payeesView";
import { Icon } from "@/components/Icon";
import { PayeesManager } from "@/components/PayeesManager";
import { combinePayees, deletePayee, renamePayee, setPayeeHidden } from "./actions";
import { addPayeeRenameRule, deletePayeeRenameRule, updatePayeeRenameRule } from "./ruleActions";

export const dynamic = "force-dynamic";

const payeeActions = {
  renamePayee,
  setPayeeHidden,
  combinePayees,
  deletePayee,
  addPayeeRenameRule,
  updatePayeeRenameRule,
  deletePayeeRenameRule,
};

/** Manage Payees (#274, ADR 0020) and Payee Rename Rules (#276, ADR 0021),
 * reached from the account register. */
export default async function PayeesPage() {
  const [budget, t] = await Promise.all([getCurrentBudget(), getTranslations()]);
  const payees = await loadPayeesView(budget.id);

  return (
    <div className="space-y-300">
      <div>
        <Link
          href="/accounts/all"
          className="flex w-fit items-center gap-0.5 text-small font-medium text-brand-700 hover:underline"
        >
          <Icon name="arrow_back" /> {t("sidebar.allAccounts")}
        </Link>
        <h1 className="mt-1 text-h2 text-neutral-800 sm:text-h1">{t("payees.title")}</h1>
        <p className="text-body text-neutral-600">{t("payees.subtitle")}</p>
      </div>
      <PayeesManager budgetId={budget.id} payees={payees} actions={payeeActions} />
    </div>
  );
}
