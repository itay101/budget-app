/**
 * YNAB's loan payoff simulator (ADR 0053), pure: how long a loan takes to
 * pay off at a monthly payment, how much interest that costs, what a
 * one-time extra payment saves, and the payment that pays it off by a
 * month. It follows ADR 0051's months: each month adds interest on what's
 * owed (to the cent), and each payment covers escrow and that interest
 * before principal. Amounts are milliunits; rates are thousandths of a
 * percent (ADR 0050).
 */

import { monthlyInterest, RATE_SCALE } from "@/lib/loans";

/** No loan runs longer than a hundred years; past that a payment never pays it off. */
const MAX_MONTHS = 1200;

export interface PayoffInput {
  /** What's owed, positive milliunits. */
  owed: number;
  interestRate: number;
  /** The monthly payment, escrow included. */
  payment: number;
  /** Escrow and fees inside each payment; only what's left pays the loan. */
  escrow?: number;
  /** A one-time extra payment made now, straight to principal. */
  extra?: number;
}

export type PayoffResult =
  | { paidOff: true; months: number; totalInterest: number }
  | { paidOff: false };

/**
 * Months until the loan is paid off, the last payment being whatever is
 * left, and the interest paid along the way. `paidOff: false` when the
 * payment never gets ahead of the interest.
 */
export function simulatePayoff({ owed, interestRate, payment, escrow = 0, extra = 0 }: PayoffInput): PayoffResult {
  let balance = owed - Math.max(0, extra);
  if (balance <= 0) return { paidOff: true, months: 0, totalInterest: 0 };
  const toLoan = payment - escrow;
  let totalInterest = 0;
  for (let months = 1; months <= MAX_MONTHS; months++) {
    const interest = monthlyInterest(balance, interestRate);
    if (toLoan <= interest) return { paidOff: false };
    totalInterest += interest;
    balance += interest - toLoan;
    if (balance <= 0) return { paidOff: true, months, totalInterest };
  }
  return { paidOff: false };
}

/** The month a loan is paid off, counting this month's payment as the first. */
export function payoffMonth(from: Date, months: number): Date {
  return new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + Math.max(0, months - 1), 1));
}

/**
 * The smallest monthly payment (to the cent, escrow added back) that pays
 * the loan off within `months` payments: the annuity payment, rounded up,
 * then nudged until the month-by-month simulation agrees.
 */
export function paymentToPayOffIn({
  owed,
  interestRate,
  escrow = 0,
  months,
}: {
  owed: number;
  interestRate: number;
  escrow?: number;
  months: number;
}): number {
  if (owed <= 0) return 0;
  const n = Math.max(1, Math.floor(months));
  const r = interestRate / (100 * RATE_SCALE * 12);
  const exact = r === 0 ? owed / n : (owed * r) / (1 - Math.pow(1 + r, -n));
  let toLoan = Math.ceil(exact / 10) * 10;
  // Rounding each month's interest to the cent can leave a last cent over.
  for (let tries = 0; tries < 1000; tries++) {
    const result = simulatePayoff({ owed, interestRate, payment: toLoan });
    if (result.paidOff && result.months <= n) break;
    toLoan += 10;
  }
  return toLoan + escrow;
}

/** Whole months from `from`'s month to `to`'s month, counting both: the payments left. */
export function monthsUntil(from: Date, to: Date): number {
  return (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + (to.getUTCMonth() - from.getUTCMonth()) + 1;
}
