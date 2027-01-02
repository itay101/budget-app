/**
 * Loan accounts (ADR 0050): YNAB's mortgage, auto, student, personal,
 * medical and other debt accounts. A loan sits off budget with what's owed
 * as a negative balance, and carries a yearly interest rate, the monthly
 * minimum the lender asks for and, on a mortgage, escrow and fees. A paired
 * category holds the money for its payments. Pure and Prisma-free.
 *
 * Amounts are milliunits (src/lib/money.ts). A rate is thousandths of a
 * percent: 4.25% is 4250.
 */

import { numberToMilliunits } from "@/lib/money";
import { UserError } from "@/lib/userError";

export const LOAN_ACCOUNT_TYPES = [
  "MORTGAGE",
  "AUTO_LOAN",
  "STUDENT_LOAN",
  "PERSONAL_LOAN",
  "MEDICAL_DEBT",
  "OTHER_DEBT",
] as const;

export type LoanAccountType = (typeof LOAN_ACCOUNT_TYPES)[number];

export function isLoanAccountType(type: string): type is LoanAccountType {
  return (LOAN_ACCOUNT_TYPES as readonly string[]).includes(type);
}

/** Thousandths of a percent in one percent. */
export const RATE_SCALE = 1000;
/** A yearly rate above 100% is a typo, not a loan. */
const MAX_RATE = 100 * RATE_SCALE;
/** Account amounts are Postgres Ints. */
const MAX_AMOUNT = 2_147_483_647;

export interface LoanDetails {
  /** Yearly rate in thousandths of a percent. */
  interestRate: number;
  /** The lender's monthly minimum payment, milliunits. */
  minimumPayment: number;
  /** Escrow and fees included in each payment, milliunits; mortgages only, else 0. */
  escrow: number;
}

export type LoanDetailsInput = Partial<Record<"interestRate" | "minimumPayment" | "escrow", string>>;

/** A rate typed as a percent ("4.25") in thousandths of a percent, or null. */
export function parseRatePercent(input: string | undefined): number | null {
  const text = (input ?? "").trim();
  if (!/^\d+(\.\d{1,3})?$/.test(text)) return null;
  const value = Math.round(Number(text) * RATE_SCALE);
  return value <= MAX_RATE ? value : null;
}

/** "4.25" for 4250: the rate as the percent the user typed. */
export function formatRatePercent(rate: number): string {
  return String(rate / RATE_SCALE);
}

function parseAmount(input: string | undefined, key: "loanMinimumPayment" | "loanEscrow"): number {
  const text = (input ?? "").trim();
  if (text === "") return 0;
  const value = numberToMilliunits(Number(text));
  if (!Number.isFinite(value) || value < 0 || value > MAX_AMOUNT) throw new UserError(key);
  return value;
}

/**
 * Validates a loan's details from a form. The rate is required (0 is a
 * valid, interest-free loan); the monthly minimum and escrow default to 0.
 * Escrow only applies to a mortgage, so any other type stores 0.
 */
export function parseLoanDetails(type: LoanAccountType, input: LoanDetailsInput): LoanDetails {
  const interestRate = parseRatePercent(input.interestRate);
  if (interestRate === null) throw new UserError("loanInterestRate");
  const minimumPayment = parseAmount(input.minimumPayment, "loanMinimumPayment");
  const escrow = type === "MORTGAGE" ? parseAmount(input.escrow, "loanEscrow") : 0;
  if (escrow > 0 && minimumPayment > 0 && escrow > minimumPayment) throw new UserError("loanEscrowOverPayment");
  return { interestRate, minimumPayment, escrow };
}

/** What a loan's starting balance stores: the amount owed as a negative
 * balance, whatever sign was typed. */
export function loanStartingBalance(owed: number): number {
  return -Math.abs(owed);
}

/** Thousandths of a percent a year, over twelve months: the divisor for a month's interest. */
const MONTHLY_RATE_DIVISOR = 100 * RATE_SCALE * 12;

/**
 * A month's interest on what's owed (ADR 0051): the yearly rate over
 * twelve, rounded to the cent like a lender's statement. `owed` is a
 * positive amount in milliunits; nothing is owed, nothing is charged.
 */
export function monthlyInterest(owed: number, interestRate: number): number {
  if (owed <= 0 || interestRate <= 0) return 0;
  const milliunits = (owed * interestRate) / MONTHLY_RATE_DIVISOR;
  return Math.round(milliunits / 10) * 10;
}

function firstOfMonthUTC(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
}

/**
 * The months whose interest is due on a loan, each as its first day
 * (ADR 0051): every month after `chargedThrough` up to and including the
 * month of `today`. A loan is charged from the month after it opened, so
 * `chargedThrough` starts at its first month.
 */
export function loanChargeMonths(chargedThrough: Date, today: Date): Date[] {
  const months: Date[] = [];
  const last = firstOfMonthUTC(today);
  let month = firstOfMonthUTC(chargedThrough);
  for (;;) {
    month = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 1));
    if (month > last) return months;
    months.push(month);
  }
}

/** The month a new loan's charges start after: the month it opened (ADR 0051). */
export function loanChargesStartAfter(openedOn: Date): Date {
  return firstOfMonthUTC(openedOn);
}
