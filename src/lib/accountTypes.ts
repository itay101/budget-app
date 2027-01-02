export const ACCOUNT_TYPE_OPTIONS = [
  { value: "CHECKING", label: "Checking" },
  { value: "SAVINGS", label: "Savings" },
  { value: "CREDIT_CARD", label: "Credit Card" },
  { value: "CASH", label: "Cash" },
  { value: "LINE_OF_CREDIT", label: "Line of Credit" },
  // YNAB's tracking types (ADR 0050). OTHER keeps its stored name and is
  // YNAB's Asset ("otherAsset" in its API).
  { value: "OTHER", label: "Asset" },
  { value: "LIABILITY", label: "Liability" },
  // Loan accounts (ADR 0050).
  { value: "MORTGAGE", label: "Mortgage" },
  { value: "AUTO_LOAN", label: "Auto Loan" },
  { value: "STUDENT_LOAN", label: "Student Loan" },
  { value: "PERSONAL_LOAN", label: "Personal Loan" },
  { value: "MEDICAL_DEBT", label: "Medical Debt" },
  { value: "OTHER_DEBT", label: "Other Debt" },
] as const;

export const ACCOUNT_TYPES = ACCOUNT_TYPE_OPTIONS.map((o) => o.value);

export type AccountType = (typeof ACCOUNT_TYPES)[number];

/**
 * YNAB's account groups, in its Add Account order (ADR 0050). The group is
 * what decides whether an account is on budget: Cash and Credit are, Loans
 * and Tracking aren't.
 */
export const ACCOUNT_TYPE_GROUPS = [
  { group: "cash", types: ["CHECKING", "SAVINGS", "CASH"] },
  { group: "credit", types: ["CREDIT_CARD", "LINE_OF_CREDIT"] },
  {
    group: "loans",
    types: ["MORTGAGE", "AUTO_LOAN", "STUDENT_LOAN", "PERSONAL_LOAN", "MEDICAL_DEBT", "OTHER_DEBT"],
  },
  { group: "tracking", types: ["OTHER", "LIABILITY"] },
] as const satisfies readonly { group: string; types: readonly AccountType[] }[];

export type AccountTypeGroup = (typeof ACCOUNT_TYPE_GROUPS)[number]["group"];

/** The group a type belongs to (ADR 0050). */
export function accountTypeGroup(type: string): AccountTypeGroup {
  const found = ACCOUNT_TYPE_GROUPS.find((g) => (g.types as readonly string[]).includes(type));
  return found ? found.group : "tracking";
}

/** Whether an account of this type is on budget: Cash and Credit types are, like YNAB (ADR 0050). */
export function isOnBudgetType(type: string): boolean {
  const group = accountTypeGroup(type);
  return group === "cash" || group === "credit";
}

/**
 * Whether a growing balance on this account type means more debt, not more
 * money - a Credit Card or Line of Credit purchase increases what's owed,
 * the opposite of every other account type. New cards default to on-budget
 * and get a Payment Category (ADR 0010). File Import auto-flips a
 * single-column amount's sign for the same reason: an export's positive
 * "charge" is an outflow here, not an inflow.
 */

import type { UserErrorInfo } from "@/lib/userErrorInfo";
export function isDebtAccountType(type: string): boolean {
  return type === "CREDIT_CARD" || type === "LINE_OF_CREDIT";
}

/** An account's type locks once it has transactions, like the on-budget flag (ADR 0007, ADR 0010). */
/** Shown in the Edit account popover once an account has transactions
 * (ADR 0050). The app shows accounts.typeLocked; e2e/transfers.spec.ts
 * reads this English copy. */
export const ACCOUNT_TYPE_LOCKED_MESSAGE =
  "Account type can't be changed once the account has transactions. Close this account and open a new one.";

export function accountTypeChangeError(
  hasTransactions: boolean,
  next: string,
  current: string,
): UserErrorInfo | null {
  if (next !== current && hasTransactions) return { key: "accountTypeLocked" };
  return null;
}
