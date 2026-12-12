import { getTranslations } from "next-intl/server";
import { prisma } from "@/lib/prisma";
import { getCurrentBudget } from "@/lib/budget";
import { formatMilliunits } from "@/lib/money";
import { AccountsTable } from "@/components/AccountsTable";
import { updateAccount } from "./actions";
import { enterDueScheduledTransactions } from "./scheduledEntry";

export const dynamic = "force-dynamic";

export default async function AccountsPage() {
  const [budget, t] = await Promise.all([getCurrentBudget(), getTranslations()]);
  // ADR 0015: enter due Scheduled Transactions before reading balances.
  await enterDueScheduledTransactions(budget.id);

  // Includes closed accounts too — this page is where you'd reopen one,
  // so it can't filter them out the way the sidebar and budget do.
  const accounts = await prisma.account.findMany({
    where: { budgetId: budget.id },
    orderBy: { createdAt: "asc" },
    // A split counts once; its lines aren't separate transactions (ADR 0016).
    include: { _count: { select: { transactions: { where: { parentTransactionId: null } } } } },
  });

  const totalOnBudget = accounts
    .filter((a) => a.onBudget && !a.closed)
    .reduce((sum, a) => sum + a.balance, 0);

  return (
    <div className="space-y-300">
      <div>
        <h1 className="text-h2 text-neutral-800 sm:text-h1">{t("nav.accounts")}</h1>
        <p className="text-body text-neutral-600">
          {t.rich("accounts.onBudgetTotal", {
            amount: formatMilliunits(totalOnBudget, budget.currency),
            ltr: (chunks) => <span dir="ltr">{chunks}</span>,
          })}
        </p>
      </div>

      <AccountsTable
        accounts={accounts.map(({ _count, ...account }) => ({
          ...account,
          onBudgetLocked: _count.transactions > 0,
        }))}
        currency={budget.currency}
        updateAccount={updateAccount}
      />
    </div>
  );
}
