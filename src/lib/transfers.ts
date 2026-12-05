/**
 * Account-to-account Transfers (ADR 0007 / #223).
 *
 * A Transfer is two Transaction rows with opposite amounts, each pointing
 * at the other through `transferTransactionId`. payeeId stays null; the UI
 * shows "Transfer: <other account>" from the link. Category rules and the
 * create/link behaviour follow the resolution of #138.
 */

/** UI / payee-picker label prefix. The account name follows after ": ". */
export const TRANSFER_PAYEE_PREFIX = "Transfer: ";

/** Shown when On budget is locked after an account has transactions (ADR 0007). */
export const ON_BUDGET_LOCKED_MESSAGE =
  "On budget can't be changed once an account has transactions. Close this account and open a new one.";

/** #243 / ADR 0015: a schedule was made for the account's on/off budget
 * side (its category, or a Transfer's category rule), so it locks too. */
export const ON_BUDGET_SCHEDULED_MESSAGE =
  "On budget can't be changed while this account has scheduled transactions. Delete them first.";

/**
 * How far apart (calendar days) an unlinked opposite-amount row in the
 * other account may be from the transfer's date and still be offered as a
 * link target (#138: "within a few days").
 */
export const TRANSFER_LINK_MATCH_DAYS = 3;

export function transferPayeeName(otherAccountName: string): string {
  return `${TRANSFER_PAYEE_PREFIX}${otherAccountName}`;
}

/**
 * If `payeeName` is a Transfer picker choice, returns the other account's
 * name; otherwise null. Matching is case-sensitive on the prefix, and the
 * name is trimmed.
 */
export function parseTransferPayeeName(payeeName: string): string | null {
  const trimmed = payeeName.trim();
  if (!trimmed.startsWith(TRANSFER_PAYEE_PREFIX)) return null;
  const name = trimmed.slice(TRANSFER_PAYEE_PREFIX.length).trim();
  return name || null;
}

export type TransferCategorySides = {
  /** Category allowed / required on the from (source) row. */
  from: "none" | "required";
  /** Category allowed / required on the to (destination) row. */
  to: "none" | "required";
};

/**
 * YNAB's categorization rule for a Transfer (#138 / ADR 0007):
 * - on ↔ on: neither row has a category
 * - on ↔ off: the on-budget row must have one
 * - off ↔ off: neither row has a category
 *
 * `fromOnBudget` / `toOnBudget` are the Accounts of the two sides.
 */
export function transferCategoryRule(
  fromOnBudget: boolean,
  toOnBudget: boolean,
): TransferCategorySides {
  if (fromOnBudget && toOnBudget) return { from: "none", to: "none" };
  if (!fromOnBudget && !toOnBudget) return { from: "none", to: "none" };
  return {
    from: fromOnBudget ? "required" : "none",
    to: toOnBudget ? "required" : "none",
  };
}

/**
 * Validates the category chosen for one side of a Transfer. Returns an
 * error message, or null when the choice is allowed.
 */
export function transferCategoryError(
  side: "none" | "required",
  categoryId: string | null,
): string | null {
  if (side === "none" && categoryId) {
    return "This transfer can't have a category";
  }
  if (side === "required" && !categoryId) {
    return "Categorize the on-budget side of this transfer";
  }
  return null;
}

/** Inclusive date window around `date` for link-candidate matching. */
export function transferLinkMatchWindow(
  date: Date,
  days: number = TRANSFER_LINK_MATCH_DAYS,
): { gte: Date; lte: Date } {
  const gte = new Date(date);
  gte.setUTCDate(gte.getUTCDate() - days);
  gte.setUTCHours(0, 0, 0, 0);
  const lte = new Date(date);
  lte.setUTCDate(lte.getUTCDate() + days);
  lte.setUTCHours(23, 59, 59, 999);
  return { gte, lte };
}
