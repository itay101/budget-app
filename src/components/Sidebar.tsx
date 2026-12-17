import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { prisma } from "@/lib/prisma";
import { getCurrentBudget, listBudgets } from "@/lib/budget";
import { getCurrentUser } from "@/lib/auth";
import { formatMilliunits, getCurrencySymbol } from "@/lib/money";
import { CURRENCY_OPTIONS } from "@/lib/currencies";
import { createAccount } from "@/app/(app)/accounts/actions";
import { enterDueScheduledTransactions } from "@/app/(app)/accounts/scheduledEntry";
import {
  createBudget,
  deleteBudget,
  renameBudget,
  setDefaultBudget,
  switchBudget,
} from "@/app/budgets/actions";
import { cancelInvite, resendInvite, sendInvite } from "@/app/budgets/inviteActions";
import {
  leaveBudget,
  removeCollaborator,
  transferOwnership,
} from "@/app/budgets/membershipActions";
import { AddAccountPopover } from "@/components/AddAccountPopover";
import { BudgetSwitcherList } from "@/components/BudgetSwitcherList";
import { DeactivateAccountControl } from "@/components/DeactivateAccountControl";
import { deactivateAccount, signOut } from "@/app/auth/actions";
import { setLocale } from "@/app/locale/actions";
import { LanguagePicker } from "@/components/LanguagePicker";
import { SidebarNav } from "./SidebarNav";

export async function Sidebar() {
  const [budget, budgets, user, t] = await Promise.all([
    getCurrentBudget(),
    listBudgets(),
    getCurrentUser(),
    getTranslations(),
  ]);
  // ADR 0015: the layout renders alongside the page, so it enters due
  // Scheduled Transactions too before showing balances. The page's own
  // call and this one can't both enter an occurrence (compare-and-set).
  await enterDueScheduledTransactions(budget.id);
  const allAccounts = await prisma.account.findMany({
    where: { budgetId: budget.id },
    orderBy: { createdAt: "asc" },
  });
  const accounts = allAccounts.filter((a) => !a.closed);
  const closedAccounts = allAccounts.filter((a) => a.closed);

  const total = accounts.reduce((sum, a) => sum + a.balance, 0);
  const takenCurrencies = new Set(budgets.map((b) => b.currency));
  const availableCurrencies = CURRENCY_OPTIONS.filter(
    (c) => !takenCurrencies.has(c.code),
  );

  return (
    <nav className="min-h-full w-72 max-w-[85vw] shrink-0 overflow-y-auto border-e border-neutral-200 bg-neutral-0 p-200 md:h-auto md:w-56 md:max-w-none">
      <div className="mb-300 text-h3 text-neutral-800">{t("app.name")}</div>

      <div className="mb-300">
        <BudgetSwitcherList
          currentBudget={budget}
          currencySymbol={getCurrencySymbol(budget.currency)}
          budgets={budgets}
          availableCurrencies={availableCurrencies}
          switchBudget={switchBudget}
          setDefaultBudget={setDefaultBudget}
          createBudget={createBudget}
          renameBudget={renameBudget}
          deleteBudget={deleteBudget}
          sendInvite={sendInvite}
          cancelInvite={cancelInvite}
          resendInvite={resendInvite}
          removeCollaborator={removeCollaborator}
          transferOwnership={transferOwnership}
          leaveBudget={leaveBudget}
        />
      </div>

      <SidebarNav />

      <div className="mt-300">
        <div className="px-3 text-small font-medium uppercase tracking-wide text-neutral-600">
          {t("sidebar.accounts")}
        </div>
        <ul className="mt-1 space-y-0.5">
          <li>
            <Link
              href="/accounts/all"
              className="flex items-center justify-between gap-2 rounded-sm px-3 py-1.5 text-small font-medium hover:bg-neutral-100"
            >
              <span className="text-neutral-800">{t("sidebar.allAccounts")}</span>
              {/* dir="ltr" keeps a negative balance's minus before the number in Hebrew. */}
              <span
                dir="ltr"
                className={
                  "shrink-0 " +
                  (total < 0 ? "text-danger" : "text-success")
                }
              >
                {formatMilliunits(total, budget.currency)}
              </span>
            </Link>
          </li>
          {accounts.map((account) => (
            <li key={account.id}>
              <Link
                href={`/accounts/${account.id}`}
                className="flex items-center justify-between gap-2 rounded-sm px-3 py-1.5 text-small hover:bg-neutral-100"
              >
                <span className="truncate text-neutral-800">
                  {account.name}
                </span>
                <span
                  dir="ltr"
                  className={
                    "shrink-0 font-medium " +
                    (account.balance < 0 ? "text-danger" : "text-success")
                  }
                >
                  {formatMilliunits(account.balance, budget.currency)}
                </span>
              </Link>
            </li>
          ))}
          {accounts.length === 0 && (
            <li className="px-3 py-1.5 text-small text-neutral-600">
              {t("sidebar.noAccounts")}
            </li>
          )}
        </ul>
        <AddAccountPopover
          createAccount={createAccount}
          currency={budget.currency}
        />

        {closedAccounts.length > 0 && (
          <>
            <div className="mt-300 px-3 text-small font-medium uppercase tracking-wide text-neutral-600">
              {t("sidebar.closed")}
            </div>
            <ul className="mt-1 space-y-0.5">
              {closedAccounts.map((account) => (
                <li key={account.id}>
                  <Link
                    href={`/accounts/${account.id}`}
                    className="flex items-center justify-between gap-2 rounded-sm px-3 py-1.5 text-small opacity-60 hover:bg-neutral-100 hover:opacity-100"
                  >
                    <span className="truncate text-neutral-800">
                      {account.name}
                    </span>
                    <span dir="ltr" className="shrink-0 font-medium text-neutral-600">
                      {formatMilliunits(account.balance, budget.currency)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      <div className="mt-300 space-y-1 border-t border-neutral-200 pt-200">
        <Link
          href="/connected-apps"
          className="block w-full rounded-sm px-3 py-1.5 text-start text-small text-neutral-600 hover:bg-neutral-100"
        >
          {t("sidebar.connectedApps")}
        </Link>
        <form action={signOut}>
          <button
            type="submit"
            className="w-full rounded-sm px-3 py-1.5 text-start text-small text-neutral-600 hover:bg-neutral-100"
          >
            {t("sidebar.signOut")}
          </button>
        </form>
        <LanguagePicker setLocale={setLocale} />
        <DeactivateAccountControl
          email={user.email}
          deactivateAccount={deactivateAccount}
        />
      </div>
    </nav>
  );
}
