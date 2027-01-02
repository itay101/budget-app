import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getCurrentBudget } from "@/lib/budget";
import { getCurrentUser } from "@/lib/auth";
import { lookupAccountForPage } from "@/lib/accountLookup";
import { formatMilliunits } from "@/lib/money";
import { getTransactionEditOptions } from "@/lib/transactionOptions";
import { suggestCardPayment } from "../cardPaymentActions";
import { AccountFlagsProvider } from "../AccountFlagsProvider";
import { AccountImportReviewProvider } from "../AccountImportReviewProvider";
import { parseTransactionFilters } from "@/lib/transactionFilters";
import { loadTransactionsView } from "@/lib/transactionsView";
import { TransactionsTable } from "@/components/TransactionsTable";
import { ReconcileButton } from "@/components/ReconcileButton";
import { ReconciliationProvider } from "@/components/ReconciliationContext";
import { Icon } from "@/components/Icon";
import { ManagePayeesLink } from "@/components/ManagePayeesLink";
import { RecordLoanPaymentPopover } from "@/components/RecordLoanPaymentPopover";
import { LoanPayoffSimulator } from "@/components/LoanPayoffSimulator";
import { prisma } from "@/lib/prisma";
import { formatRatePercent, isLoanAccountType } from "@/lib/loans";
import { recordLoanPayment } from "../loanActions";
import {
  createTransaction,
  updateTransaction,
  deleteTransaction,
  deleteTransactions,
  reconcileAccount,
  reconcileTransaction,
  unreconcileTransaction,
  checkImportDuplicates,
  importTransactions,
  listTransferLinkCandidates,
} from "../actions";
import { saveSplitTransaction } from "@/app/(app)/accounts/splitActions";
import { isColumnDetectionEnabled } from "@/lib/importColumnDetection";
import { loadScheduledView } from "@/lib/scheduledView";
import { ScheduledTransactionsSection } from "@/components/ScheduledTransactionsSection";
import { enterDueScheduledTransactions } from "../scheduledEntry";
import {
  createScheduledTransaction,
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

export default async function AccountPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const [{ id }, resolvedSearchParams] = await Promise.all([params, searchParams]);
  const [budget, user] = await Promise.all([getCurrentBudget(), getCurrentUser()]);
  // ADR 0015: enter due Scheduled Transactions before anything reads a
  // balance (the lookup below already does).
  await enterDueScheduledTransactions(budget.id);

  // An account from another of this user's budgets means the current
  // budget changed under this URL (switch/create/delete, #204): land on
  // the current budget's accounts list instead of a 404.
  const lookup = await lookupAccountForPage(id, budget.id, user.id);
  if (lookup.kind === "otherBudget") {
    redirect("/accounts/all");
  }
  if (lookup.kind === "notFound") {
    notFound();
  }
  const { account } = lookup;

  // The four transactions-list filters (#19-#22) are pushed down into this
  // `where` clause instead of being applied client-side (#24), so only the
  // rows the current filters actually select are ever fetched.
  const filters = parseTransactionFilters(resolvedSearchParams);

  const [
    { transactions, totalCount },
    { categoryGroups, payeeNames, payeeLastCategory, transferAccounts, flagNames },
    scheduledRows,
    t,
  ] = await Promise.all([
    loadTransactionsView({
      budgetId: budget.id,
      accountId: account.id,
      filters,
    }),
    getTransactionEditOptions(budget.id),
    loadScheduledView({ budgetId: budget.id, accountId: account.id }),
    getTranslations(),
  ]);
  // ADR 0051: a loan shows its rate, payment and paired category, and
  // pays from the budget's accounts.
  const loan = isLoanAccountType(account.type)
    ? await Promise.all([
        prisma.category.findUnique({ where: { loanForAccountId: account.id }, select: { name: true } }),
        prisma.account.findMany({
          where: { budgetId: budget.id, onBudget: true, closed: false },
          orderBy: { createdAt: "asc" },
          select: { id: true, name: true },
        }),
      ]).then(([category, payFrom]) => ({ category, payFrom }))
    : null;
  const loanDetails = loan
    ? [
        t("loans.details", {
          rate: formatRatePercent(account.interestRate ?? 0),
          payment: formatMilliunits(account.minimumPayment ?? 0, budget.currency),
        }),
        (account.escrow ?? 0) > 0 &&
          t("loans.escrowIncluded", { escrow: formatMilliunits(account.escrow ?? 0, budget.currency) }),
        loan.category ? t("loans.pairedCategory", { category: loan.category.name }) : t("loans.noPairedCategory"),
      ].filter(Boolean)
    : [];
  const accountDetails = [
    t(`accountTypes.${account.type}`),
    !account.onBudget && t("accounts.offBudget"),
    account.closed && t("accounts.closed"),
  ].filter(Boolean);

  return (
    <ReconciliationProvider
      accountId={account.id}
      currency={budget.currency}
      reconcileAccount={reconcileAccount}
    >
      <div className="space-y-300">
        <div>
          <Link
            href="/accounts/all"
            className="flex w-fit items-center gap-0.5 text-small font-medium text-brand-700 hover:underline"
          >
            <Icon name="arrow_back" /> {t("sidebar.allAccounts")}
          </Link>
          <div className="mt-1 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <div>
              <h1 className="text-h2 text-neutral-800 sm:text-h1">
                {account.name}
              </h1>
              <p className="text-body text-neutral-600">
                {accountDetails.join(" · ")}
              </p>
              {loanDetails.length > 0 && (
                <p className="text-small text-neutral-600">{loanDetails.join(" · ")}</p>
              )}
            </div>
            <div className="flex items-center gap-3">
              <div
                className={
                  "text-h3 font-semibold sm:text-h2 " +
                  (account.balance < 0 ? "text-danger" : "text-neutral-800")
                }
                dir="ltr"
              >
                {formatMilliunits(account.balance, budget.currency)}
              </div>
              {loan && !account.closed && loan.payFrom.length > 0 && (
                <RecordLoanPaymentPopover
                  loanAccountId={account.id}
                  accounts={loan.payFrom}
                  minimumPayment={account.minimumPayment ?? 0}
                  currency={budget.currency}
                  recordLoanPayment={recordLoanPayment}
                />
              )}
              <ManagePayeesLink />
              <ReconcileButton balance={account.balance} />
            </div>
          </div>
        </div>

        {loan && !account.closed && account.balance < 0 && (
          <LoanPayoffSimulator
            owed={-account.balance}
            interestRate={account.interestRate ?? 0}
            minimumPayment={account.minimumPayment ?? 0}
            escrow={account.escrow ?? 0}
            currency={budget.currency}
          />
        )}

        <ScheduledTransactionsSection
          rows={scheduledRows}
          categoryGroups={categoryGroups}
          payeeNames={payeeNames}
          transferAccounts={transferAccounts}
          accountId={account.id}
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
              accountOnBudget={account.onBudget}
              createTransaction={createTransaction}
              createScheduledTransaction={createScheduledTransaction}
              updateTransaction={updateTransaction}
              saveSplitTransaction={saveSplitTransaction}
              deleteTransaction={deleteTransaction}
              deleteTransactions={deleteTransactions}
              reconcileTransaction={reconcileTransaction}
              unreconcileTransaction={unreconcileTransaction}
              listTransferLinkCandidates={listTransferLinkCandidates}
              suggestCardPayment={suggestCardPayment}
              checkImportDuplicates={checkImportDuplicates}
              importTransactions={importTransactions}
              currency={budget.currency}
              accountBalance={account.balance}
              accountId={account.id}
              accountType={account.type}
              columnDetection={isColumnDetectionEnabled(process.env)}
            />
          </AccountImportReviewProvider>
        </AccountFlagsProvider>
      </div>
    </ReconciliationProvider>
  );
}
