import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { prisma } from "@/lib/prisma";
import { getCurrentBudget, listBudgets } from "@/lib/budget";
import { getCurrentUser } from "@/lib/auth";
import { isAppAdminEmail } from "@/lib/appAdmin";
import { formatMilliunits, getCurrencySymbol } from "@/lib/money";
import { groupAccounts } from "@/lib/accountGroups";
import { CURRENCY_OPTIONS } from "@/lib/currencies";
import { createAccount, deleteAccount, updateAccount } from "@/app/(app)/accounts/actions";
import { enterDueScheduledTransactions } from "@/app/(app)/accounts/scheduledEntry";
import {
  createBudget,
  deleteBudget,
  freshStartBudget,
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
import { Icon } from "@/components/Icon";
import { SidebarAccountGroup } from "@/components/SidebarAccountGroup";
import { SidebarAccountRow } from "@/components/SidebarAccountRow";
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

  // A Fresh Start's archive no longer holds its currency (ADR 0030).
  const takenCurrencies = new Set(
    budgets.filter((b) => !b.archived).map((b) => b.currency),
  );
  const availableCurrencies = CURRENCY_OPTIONS.filter(
    (c) => !takenCurrencies.has(c.code),
  );

  // Mint (#293): balances stay calm; only a negative one turns red.
  const balanceClass = (balance: number) =>
    balance < 0 ? "text-danger" : "text-neutral-600";

  return (
    <nav className="flex h-full w-72 max-w-[85vw] shrink-0 flex-col gap-300 overflow-y-auto border-e border-neutral-200 bg-neutral-0 px-3 py-300 md:w-64 md:max-w-none">
      <div className="flex items-center gap-2.5 px-2">
        <span
          aria-hidden="true"
          className="grid size-8 place-items-center rounded-lg bg-brand-700 text-neutral-0"
        >
          <Icon name="savings" filled />
        </span>
        <span className="text-h3 font-bold text-neutral-800">{t("app.name")}</span>
      </div>

      <div>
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
          freshStartBudget={freshStartBudget}
          sendInvite={sendInvite}
          cancelInvite={cancelInvite}
          resendInvite={resendInvite}
          removeCollaborator={removeCollaborator}
          transferOwnership={transferOwnership}
          leaveBudget={leaveBudget}
        />
      </div>

      <SidebarNav />

      {/* The account list scrolls on its own (#302), so a long list never
          pushes Connected apps and Settings off the screen. */}
      <div className="-mx-3 min-h-0 flex-1 overflow-y-auto px-3">
        {/* #413: no ACCOUNTS heading; All Accounts stays as a page, with its icon. */}
        <ul className="space-y-0.5">
          <AllAccountsRow
            label={t("sidebar.allAccounts")}
            total={formatMilliunits(total, budget.currency)}
            negative={total < 0}
          />
          {accounts.length === 0 && (
            <li className="px-3 py-1.5 text-small text-neutral-600">
              {t("sidebar.noAccounts")}
            </li>
          )}
        </ul>
        {/* #403, #410: open accounts grouped like YNAB (Cash, Credit,
            Tracking), each group with its total and a fold chevron. #297:
            each account's pencil shows on hover. */}
        {groupAccounts(accounts).map(({ group, total: groupTotal, accounts: members }) => (
          <SidebarAccountGroup
            key={group}
            group={group}
            label={t(`sidebar.groups.${group}`)}
            total={formatMilliunits(groupTotal, budget.currency)}
            totalClassName={balanceClass(groupTotal)}
          >
            {members.map((account) => (
              <SidebarAccountRow
                key={account.id}
                account={account}
                balance={formatMilliunits(account.balance, budget.currency)}
                balanceClassName={balanceClass(account.balance)}
                updateAccount={updateAccount}
              />
            ))}
          </SidebarAccountGroup>
        ))}
        <AddAccountPopover
          createAccount={createAccount}
          currency={budget.currency}
        />

        {closedAccounts.length > 0 && (
          <>
            <div className="mt-300 px-3 text-small font-semibold uppercase tracking-wider text-neutral-600">
              {t("sidebar.closed")}
            </div>
            <ul className="mt-1.5 space-y-0.5">
              {closedAccounts.map((account) => (
                <SidebarAccountRow
                  key={account.id}
                  account={account}
                  balance={formatMilliunits(account.balance, budget.currency)}
                  balanceClassName="text-neutral-500"
                  updateAccount={updateAccount}
                  deleteAccount={deleteAccount}
                />
              ))}
            </ul>
          </>
        )}
      </div>

      {/* Everyday links stay in view; Sign out, Language and Delete account
          sit one tap away under Settings rather than beside navigation. */}
      <div className="shrink-0 space-y-0.5 border-t border-neutral-200 pt-200">
        <Link
          href="/connected-apps"
          className="flex min-h-9 items-center gap-3 rounded-lg px-3 text-body text-neutral-700 hover:bg-neutral-100"
        >
          <Icon name="hub" className="text-neutral-500" />
          {t("sidebar.connectedApps")}
        </Link>
        {/* Only the App Admin manages users and App Invites (ADR 0026, #358). */}
        {isAppAdminEmail(user.email) && (
          <Link
            href="/manage"
            className="flex min-h-9 items-center gap-3 rounded-lg px-3 text-body text-neutral-700 hover:bg-neutral-100"
          >
            <Icon name="manage_accounts" className="text-neutral-500" />
            {t("sidebar.manage")}
          </Link>
        )}
        <details className="group">
          <summary className="flex min-h-9 cursor-pointer list-none items-center gap-3 rounded-lg px-3 text-body text-neutral-700 hover:bg-neutral-100 [&::-webkit-details-marker]:hidden">
            <Icon name="settings" className="text-neutral-500" />
            <span className="flex-1">{t("sidebar.settings")}</span>
            <Icon
              name="expand_more"
              className="text-neutral-500 transition-transform group-open:rotate-180"
            />
          </summary>
          <div className="mt-1 space-y-1 rounded-lg bg-neutral-50 py-1">
            <LanguagePicker setLocale={setLocale} />
            <form action={signOut}>
              <button
                type="submit"
                className="w-full rounded-sm px-3 py-1.5 text-start text-small text-neutral-700 hover:bg-neutral-100"
              >
                {t("sidebar.signOut")}
              </button>
            </form>
            <DeactivateAccountControl
              email={user.email}
              deactivateAccount={deactivateAccount}
            />
          </div>
        </details>
      </div>
    </nav>
  );
}

/**
 * The All Accounts page, first in the account list with an icon like the
 * main navigation's (#413), and the total of every open account.
 */
function AllAccountsRow({ label, total, negative }: { label: string; total: string; negative: boolean }) {
  return (
    <li>
      <Link
        href="/accounts/all"
        className="flex min-h-9 items-center gap-3 rounded-lg px-3 text-body font-medium text-neutral-800 hover:bg-neutral-100"
      >
        <Icon name="list_alt" className="text-neutral-500" />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {/* dir="ltr" keeps a negative balance's minus before the number in Hebrew. */}
        <span dir="ltr" className={"shrink-0 " + (negative ? "text-danger" : "text-neutral-800")}>
          {total}
        </span>
      </Link>
    </li>
  );
}
