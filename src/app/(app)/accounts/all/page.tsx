import { getTranslations } from "next-intl/server";
import { prisma } from "@/lib/prisma";
import { getCurrentBudget } from "@/lib/budget";
import { formatMilliunits } from "@/lib/money";
import { getTransactionEditOptions } from "@/lib/transactionOptions";
import { AccountFlagsProvider } from "../AccountFlagsProvider";
import { AccountImportReviewProvider } from "../AccountImportReviewProvider";
import { parseTransactionFilters } from "@/lib/transactionFilters";
import { loadTransactionsView } from "@/lib/transactionsView";
import { TransactionsTable } from "@/components/TransactionsTable";
import { ManagePayeesLink } from "@/components/ManagePayeesLink";
import {
  updateTransaction,
  deleteTransaction,
  deleteTransactions,
  reconcileTransaction,
  unreconcileTransaction,
} from "../actions";
import { saveSplitTransaction } from "@/app/(app)/accounts/splitActions";
import { loadScheduledView } from "@/lib/scheduledView";
import { ScheduledTransactionsSection } from "@/components/ScheduledTransactionsSection";
import { enterDueScheduledTransactions } from "../scheduledEntry";
import {
  deleteScheduledTransaction,
  enterScheduledTransactionNow,
  skipScheduledTransaction,
  updateScheduledTransaction,
} from "../scheduleActions";

const scheduleActions = {
  updateScheduledTransaction,
  skipScheduledTransaction,
  enterScheduledTransactionNow,
  deleteScheduledTransaction,
};

export const dynamic = "force-dynamic";

export default async function AllAccountsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const resolvedSearchParams = await searchParams;
  const budget = await getCurrentBudget();
  // ADR 0015: enter due Scheduled Transactions before reading balances.
  await enterDueScheduledTransactions(budget.id);

  // The four transactions-list filters (#19-#22) are pushed down into this
  // `where` clause instead of being applied client-side (#24), so only the
  // rows the current filters actually select are ever fetched.
  const filters = parseTransactionFilters(resolvedSearchParams);

  const [
    accounts,
    { transactions, totalCount },
    { categoryGroups, payeeNames, payeeLastCategory, transferAccounts, flagNames },
    scheduledRows,
    t,
  ] = await Promise.all([
    prisma.account.findMany({
      where: { budgetId: budget.id, closed: false },
    }),
    loadTransactionsView({ budgetId: budget.id, filters }),
    getTransactionEditOptions(budget.id),
    loadScheduledView({ budgetId: budget.id }),
    getTranslations(),
  ]);

  const total = accounts.reduce((sum, a) => sum + a.balance, 0);

  return (
    <div className="space-y-300">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <div>
          <h1 className="text-h2 text-neutral-800 sm:text-h1">{t("sidebar.allAccounts")}</h1>
          <p className="text-body text-neutral-600">
            {t("accounts.allAccountsSubtitle", { count: accounts.length })}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div
            className={
              "text-h3 font-semibold sm:text-h2 " +
              (total < 0 ? "text-danger" : "text-neutral-800")
            }
            dir="ltr"
          >
            {formatMilliunits(total, budget.currency)}
          </div>
          <ManagePayeesLink />
        </div>
      </div>

      <ScheduledTransactionsSection
        rows={scheduledRows}
        categoryGroups={categoryGroups}
        payeeNames={payeeNames}
        transferAccounts={transferAccounts}
        showAccount
        currency={budget.currency}
        actions={scheduleActions}
      />

      <AccountFlagsProvider flagNames={flagNames}>
        <AccountImportReviewProvider>
          <TransactionsTable
            transactions={transactions}
            totalCount={totalCount}
            categoryGroups={categoryGroups}
            payeeNames={payeeNames}
            payeeLastCategory={payeeLastCategory}
            transferAccounts={transferAccounts}
            updateTransaction={updateTransaction}
              saveSplitTransaction={saveSplitTransaction}
            deleteTransaction={deleteTransaction}
            deleteTransactions={deleteTransactions}
            reconcileTransaction={reconcileTransaction}
            unreconcileTransaction={unreconcileTransaction}
            currency={budget.currency}
            showAccount
          />
        </AccountImportReviewProvider>
      </AccountFlagsProvider>
    </div>
  );
}
