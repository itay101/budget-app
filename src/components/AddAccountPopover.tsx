"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ACCOUNT_TYPE_OPTIONS } from "@/lib/accountTypes";
import { MoneyInput } from "@/components/MoneyInput";
import { AddFormPopover } from "@/components/AddFormPopover";

/**
 * The sidebar's "+ Add account" button, opening a small popover (same
 * pattern as MoveMoneyPopover) with the create-account form, instead of
 * navigating to the Accounts page. Once the account is created it opens
 * that account's page (#195); a failed create keeps the popover open with
 * its error and stays put. With `stayOnPage` (the budget page's first
 * account prompt, #369) it refreshes the page it's on instead.
 */
const SIDEBAR_TRIGGER =
  "mt-0.5 flex min-h-9 w-full items-center gap-3 rounded-lg px-3 text-start text-body font-medium text-brand-700 hover:bg-brand-50";

export function AddAccountPopover({
  createAccount,
  currency,
  stayOnPage = false,
  triggerClassName = SIDEBAR_TRIGGER,
}: {
  createAccount: (formData: FormData) => Promise<{ id: string }>;
  currency: string;
  stayOnPage?: boolean;
  triggerClassName?: string;
}) {
  const router = useRouter();
  const t = useTranslations();
  return (
    <AddFormPopover
      triggerLabel={t("sidebar.addAccount")}
      triggerClassName={triggerClassName}
      title={t("sidebar.addAccount")}
      submitLabel={t("sidebar.addAccount")}
      onSubmit={createAccount}
      onSuccess={({ id }) => (stayOnPage ? router.refresh() : router.push(`/accounts/${id}`))}
    >
      <div>
        <label
          className="block text-small text-neutral-600"
          htmlFor="new-account-name"
        >
          {t("common.name")}
        </label>
        <input
          id="new-account-name"
          name="name"
          required
          autoFocus
          className="mt-1 w-full rounded-sm border border-neutral-200 px-2 py-1 text-body focus:border-brand-700 focus:outline-hidden focus:ring-1 focus:ring-brand-700"
        />
      </div>
      <div>
        <label
          className="block text-small text-neutral-600"
          htmlFor="new-account-type"
        >
          {t("sidebar.accountType")}
        </label>
        <select
          id="new-account-type"
          name="type"
          defaultValue="CHECKING"
          className="mt-1 w-full rounded-sm border border-neutral-200 px-2 py-1 text-body focus:border-brand-700 focus:outline-hidden focus:ring-1 focus:ring-brand-700"
        >
          {ACCOUNT_TYPE_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {t(`accountTypes.${option.value}`)}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label
          className="block text-small text-neutral-600"
          htmlFor="new-account-balance"
        >
          {t("sidebar.startingBalance")}
        </label>
        <MoneyInput
          id="new-account-balance"
          name="balance"
          currency={currency}
          defaultValue={0}
          className="mt-1 w-full rounded-sm border border-neutral-200 px-2 py-1 text-body focus:border-brand-700 focus:outline-hidden focus:ring-1 focus:ring-brand-700"
        />
      </div>
    </AddFormPopover>
  );
}
