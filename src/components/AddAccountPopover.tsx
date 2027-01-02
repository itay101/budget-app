"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ACCOUNT_TYPE_GROUPS } from "@/lib/accountTypes";
import { isLoanAccountType } from "@/lib/loans";
import { MoneyInput } from "@/components/MoneyInput";
import { AddFormPopover } from "@/components/AddFormPopover";

/**
 * The sidebar's "+ Add account" button, opening a small popover (same
 * pattern as MoveMoneyPopover) with the create-account form, instead of
 * navigating to the Accounts page. Once the account is created it opens
 * that account's page (#195); a failed create keeps the popover open with
 * its error and stays put. With `stayOnPage` (the budget page's first
 * account prompt, #369) it refreshes the page it's on instead.
 *
 * Types are grouped like YNAB's (Cash, Credit, Loans, Tracking), and the
 * group decides whether the account is on budget (ADR 0050). A loan also
 * asks for its rate, monthly payment and, for a mortgage, escrow, and can
 * create a category paired with it for its payments.
 */
const FIELD =
  "mt-1 w-full rounded-sm border border-neutral-200 px-2 py-1 text-body focus:border-brand-700 focus:outline-hidden focus:ring-1 focus:ring-brand-700";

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
  const [type, setType] = useState("CHECKING");
  const loan = isLoanAccountType(type);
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
          className={FIELD}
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
          value={type}
          onChange={(event) => setType(event.target.value)}
          className={FIELD}
        >
          {ACCOUNT_TYPE_GROUPS.map(({ group, types }) => (
            <optgroup key={group} label={t(`sidebar.groups.${group}`)}>
              {types.map((value) => (
                <option key={value} value={value}>
                  {t(`accountTypes.${value}`)}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>
      <div>
        <label
          className="block text-small text-neutral-600"
          htmlFor="new-account-balance"
        >
          {loan ? t("sidebar.amountOwed") : t("sidebar.startingBalance")}
        </label>
        <MoneyInput
          id="new-account-balance"
          name="balance"
          currency={currency}
          defaultValue={0}
          className={FIELD}
        />
      </div>
      {loan && <LoanFields type={type} currency={currency} />}
    </AddFormPopover>
  );
}

/** A loan's rate, monthly payment, escrow (mortgage only) and paired category (ADR 0050). */
function LoanFields({ type, currency }: { type: string; currency: string }) {
  const t = useTranslations("sidebar");
  return (
    <>
      <div>
        <label className="block text-small text-neutral-600" htmlFor="new-account-rate">
          {t("interestRate")}
        </label>
        <input
          id="new-account-rate"
          name="interestRate"
          type="number"
          inputMode="decimal"
          min={0}
          max={100}
          step={0.001}
          required
          dir="ltr"
          className={FIELD}
        />
      </div>
      <div>
        <label className="block text-small text-neutral-600" htmlFor="new-account-minimum">
          {t("minimumPayment")}
        </label>
        <MoneyInput id="new-account-minimum" name="minimumPayment" currency={currency} min={0} className={FIELD} />
      </div>
      {type === "MORTGAGE" && (
        <div>
          <label className="block text-small text-neutral-600" htmlFor="new-account-escrow">
            {t("escrow")}
          </label>
          <MoneyInput id="new-account-escrow" name="escrow" currency={currency} min={0} className={FIELD} />
        </div>
      )}
      <label className="flex items-center gap-2 text-small text-neutral-700">
        <input type="checkbox" name="pairCategory" value="true" defaultChecked className="h-4 w-4" />
        {t("pairNewCategory")}
      </label>
    </>
  );
}
