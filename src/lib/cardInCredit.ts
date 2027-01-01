/**
 * YNAB's rule for a card in credit (ADR 0045): while a card's balance is
 * positive it works like a cash account. Spending out of that positive
 * balance is cash spending (so an unfunded purchase is cash overspending,
 * and nothing moves to the Payment Category), a refund or payment that
 * lifts the balance above zero adds cash, and that cash leaving again by a
 * transfer to a cash account isn't new debt. Pure: getBudgetMonthRows feeds
 * it each card's rows in order and folds the result into the per-month
 * totals of ADR 0010 and ADR 0044. Amounts are milliunits.
 */

export type CardRowKind =
  /** A categorized (or uncategorized) purchase or refund, split or not. */
  | "spending"
  /** An on-budget transfer into the card from a cash account. */
  | "payment"
  /** An on-budget transfer out of the card to a cash account. */
  | "advance"
  /** Anything else that moves the balance: income, a starting balance, a
   * transfer between cards. */
  | "other";

export interface CardRow {
  accountId: string;
  /** Budget Month, `YYYY-MM`. */
  month: string;
  amount: number;
  kind: CardRowKind;
  /** For spending, where its amount goes: one line, or a split's lines. */
  lines: readonly { categoryId: string; amount: number }[];
}

export interface CashPart {
  categoryId: string;
  accountId: string;
  month: string;
  /** Signed: negative is cash spent from the card's positive balance. */
  amount: number;
}

export interface InCreditEffects {
  /** Category activity that counts as cash instead of card spending. */
  cash: CashPart[];
  /** Change to Ready to Assign's inflow from debt accounts, by month: a
   * payment's surplus above zero adds to it, and a transfer out of the
   * card's own positive balance takes back what ADR 0044 counted as debt. */
  debtInflow: Map<string, number>;
}

/** How much of a row happens above zero: max(0, after) − max(0, before). */
function aboveZero(before: number, amount: number): number {
  return Math.max(0, before + amount) - Math.max(0, before);
}

/** `cash` split across the lines in proportion to their amounts, the
 * remainder on the first line so the parts add up exactly. */
function splitAcross(cash: number, row: CardRow): { categoryId: string; amount: number }[] {
  if (row.lines.length === 1) return [{ categoryId: row.lines[0].categoryId, amount: cash }];
  const total = row.lines.reduce((sum, line) => sum + line.amount, 0);
  if (total === 0) return [];
  const parts = row.lines.map((line) => ({
    categoryId: line.categoryId,
    amount: Math.trunc((cash * line.amount) / total),
  }));
  parts[0].amount += cash - parts.reduce((sum, part) => sum + part.amount, 0);
  return parts;
}

/** Adds to a month's total, dropping the month once it nets to zero. */
function add(map: Map<string, number>, key: string, amount: number) {
  const total = (map.get(key) ?? 0) + amount;
  if (total === 0) map.delete(key);
  else map.set(key, total);
}

/**
 * Walks each card's rows in date order (the caller sorts them by account,
 * then date) and returns what happened while the card was in credit.
 */
export function inCreditEffects(rows: readonly CardRow[]): InCreditEffects {
  const balances = new Map<string, number>();
  const cash: CashPart[] = [];
  const debtInflow = new Map<string, number>();

  for (const row of rows) {
    const before = balances.get(row.accountId) ?? 0;
    balances.set(row.accountId, before + row.amount);
    const part = aboveZero(before, row.amount);
    if (part === 0) continue;
    if (row.kind === "spending") {
      for (const line of splitAcross(part, row)) {
        if (line.amount !== 0) cash.push({ ...line, accountId: row.accountId, month: row.month });
      }
    } else if (row.kind === "payment" || row.kind === "advance") {
      add(debtInflow, row.month, part);
    }
  }
  return { cash, debtInflow };
}
