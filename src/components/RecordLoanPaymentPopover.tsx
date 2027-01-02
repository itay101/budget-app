"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { MoneyInput } from "@/components/MoneyInput";
import { AddFormPopover } from "@/components/AddFormPopover";

const FIELD =
  "mt-1 w-full rounded-sm border border-neutral-200 px-2 py-1 text-body focus:border-brand-700 focus:outline-hidden focus:ring-1 focus:ring-brand-700";

const TRIGGER =
  "flex items-center gap-1 rounded-md border border-neutral-200 bg-neutral-0 px-2 py-1 text-small font-medium text-brand-700 hover:bg-brand-50";

function todayInput(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * A loan's Record payment button (ADR 0051): pays the loan from one of the
 * budget's accounts, out of the loan's paired category, with the monthly
 * payment filled in.
 */
export function RecordLoanPaymentPopover({
  loanAccountId,
  accounts,
  minimumPayment,
  currency,
  recordLoanPayment,
}: {
  loanAccountId: string;
  accounts: { id: string; name: string }[];
  minimumPayment: number;
  currency: string;
  recordLoanPayment: (formData: FormData) => Promise<void>;
}) {
  const t = useTranslations("loans");
  const router = useRouter();
  return (
    <AddFormPopover
      triggerLabel={t("recordPayment")}
      triggerClassName={TRIGGER}
      title={t("recordPayment")}
      submitLabel={t("recordPayment")}
      onSubmit={recordLoanPayment}
      onSuccess={() => router.refresh()}
    >
      <input type="hidden" name="loanAccountId" value={loanAccountId} />
      <div>
        <label className="block text-small text-neutral-600" htmlFor="loan-payment-from">
          {t("payFrom")}
        </label>
        <select id="loan-payment-from" name="fromAccountId" required className={FIELD}>
          {accounts.map((account) => (
            <option key={account.id} value={account.id}>
              {account.name}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className="block text-small text-neutral-600" htmlFor="loan-payment-amount">
          {t("amount")}
        </label>
        <MoneyInput
          id="loan-payment-amount"
          name="amount"
          currency={currency}
          min={0}
          required
          defaultValue={minimumPayment > 0 ? minimumPayment / 1000 : undefined}
          className={FIELD}
        />
      </div>
      <div>
        <label className="block text-small text-neutral-600" htmlFor="loan-payment-date">
          {t("date")}
        </label>
        <input id="loan-payment-date" name="date" type="date" required defaultValue={todayInput()} dir="ltr" className={FIELD} />
      </div>
    </AddFormPopover>
  );
}
