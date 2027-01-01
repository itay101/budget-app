"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { AddAccountPopover } from "@/components/AddAccountPopover";
import { Icon } from "@/components/Icon";

/**
 * What the budget page shows before the Budget has an account and when
 * the Getting started checklist isn't there to say so, as after a blank
 * start (#369, ADR 0038): there's nothing to budget yet, so instead of an
 * empty month, Ready to Assign and category table, one prompt to add the
 * first account: by hand, or from a bank statement through the statement
 * tool, which opens the bank account and its cards (#370). The new account
 * stays on the budget page, which then shows the month.
 */
export function FirstAccountPrompt({
  createAccount,
  currency,
}: {
  createAccount: (formData: FormData) => Promise<{ id: string }>;
  currency: string;
}) {
  const t = useTranslations("budget.firstAccount");
  return (
    <section
      aria-labelledby="first-account-title"
      className="flex flex-col items-start gap-200 rounded-lg border border-brand-100 bg-neutral-0 p-300"
    >
      <span className="grid size-10 place-items-center rounded-full bg-brand-50 text-brand-700">
        <Icon name="account_balance" className="text-[22px]" />
      </span>
      <div className="space-y-1">
        <h2 id="first-account-title" className="text-h3 text-neutral-800">
          {t("title")}
        </h2>
        <p className="text-small text-neutral-600">{t("hint")}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Link
          href="/statements"
          className="rounded-sm bg-brand-700 px-3 py-1.5 text-small font-medium text-neutral-0 hover:bg-brand-800"
        >
          {t("fromStatement")}
        </Link>
        <AddAccountPopover
          createAccount={createAccount}
          currency={currency}
          stayOnPage
          triggerClassName="rounded-sm border border-neutral-300 px-3 py-1.5 text-small font-medium text-neutral-700 hover:bg-neutral-100"
        />
      </div>
    </section>
  );
}
