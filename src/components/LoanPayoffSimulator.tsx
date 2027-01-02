"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { MoneyInput } from "@/components/MoneyInput";
import { formatMilliunitsLtr, numberToMilliunits } from "@/lib/money";
import { monthsUntil, payoffMonth, paymentToPayOffIn, simulatePayoff } from "@/lib/loanPayoff";

const FIELD =
  "mt-1 w-full rounded-sm border border-neutral-200 bg-neutral-0 px-2 py-1 text-body focus:border-brand-700 focus:outline-hidden focus:ring-1 focus:ring-brand-700";

function amountFrom(input: string): number {
  const value = numberToMilliunits(Number(input));
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function thisMonth(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), 1));
}

/**
 * YNAB's payoff simulator on a loan's page (ADR 0053): try a monthly
 * payment and a one-time extra payment to see the payoff month, the
 * interest and what the extra saves, or pick a month to see the payment
 * that pays it off by then. Nothing here is saved.
 */
export function LoanPayoffSimulator({
  owed,
  interestRate,
  minimumPayment,
  escrow,
  currency,
}: {
  owed: number;
  interestRate: number;
  minimumPayment: number;
  escrow: number;
  currency: string;
}) {
  const t = useTranslations("loans.simulator");
  const locale = useLocale();
  const [payment, setPayment] = useState(minimumPayment > 0 ? String(minimumPayment / 1000) : "");
  const [extra, setExtra] = useState("");
  const [byMonth, setByMonth] = useState("");

  const fmt = (milliunits: number) => formatMilliunitsLtr(milliunits, currency);
  const monthLabel = (month: Date) =>
    new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(month);
  const start = thisMonth();

  const input = { owed, interestRate, payment: amountFrom(payment), escrow };
  const base = simulatePayoff(input);
  const withExtra = amountFrom(extra) > 0 ? simulatePayoff({ ...input, extra: amountFrom(extra) }) : null;

  const target = /^\d{4}-\d{2}$/.test(byMonth) ? new Date(`${byMonth}-01T00:00:00Z`) : null;
  const targetMonths = target ? monthsUntil(start, target) : 0;
  const neededPayment =
    target && targetMonths >= 1 ? paymentToPayOffIn({ owed, interestRate, escrow, months: targetMonths }) : null;

  return (
    <section aria-label={t("title")} className="rounded-lg border border-neutral-200 bg-neutral-0 p-200">
      <h2 className="text-h4 font-semibold text-neutral-800">{t("title")}</h2>
      <div className="mt-2 grid gap-200 sm:grid-cols-3">
        <label className="block text-small text-neutral-600">
          {t("payment")}
          <MoneyInput
            name="simPayment"
            currency={currency}
            min={0}
            value={payment}
            onChange={(event) => setPayment(event.target.value)}
            className={FIELD}
          />
        </label>
        <label className="block text-small text-neutral-600">
          {t("extra")}
          <MoneyInput
            name="simExtra"
            currency={currency}
            min={0}
            value={extra}
            onChange={(event) => setExtra(event.target.value)}
            className={FIELD}
          />
        </label>
        <label className="block text-small text-neutral-600">
          {t("payOffBy")}
          <input
            type="month"
            value={byMonth}
            onChange={(event) => setByMonth(event.target.value)}
            dir="ltr"
            className={FIELD}
          />
        </label>
      </div>

      <ul className="mt-200 space-y-1 text-body text-neutral-800" aria-live="polite">
        {amountFrom(payment) === 0 ? (
          <li>{t("enterPayment")}</li>
        ) : base.paidOff ? (
          <>
            <li>{t("paidOff", { months: base.months, month: monthLabel(payoffMonth(start, base.months)) })}</li>
            <li>{t("totalInterest", { interest: fmt(base.totalInterest) })}</li>
          </>
        ) : (
          <li className="text-danger">{t("neverPaidOff")}</li>
        )}
        {withExtra && base.paidOff && withExtra.paidOff && (
          <li className="text-success">
            {t("extraSaves", {
              interest: fmt(base.totalInterest - withExtra.totalInterest),
              months: base.months - withExtra.months,
            })}
          </li>
        )}
        {neededPayment !== null && target && (
          <li>{t("paymentForDate", { payment: fmt(neededPayment), month: monthLabel(target) })}</li>
        )}
        {target && targetMonths < 1 && <li className="text-danger">{t("pickLaterMonth")}</li>}
      </ul>
    </section>
  );
}
