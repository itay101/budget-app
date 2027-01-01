import { cardChargeOf, statementMonthCount, type StatementRow } from "./statementCards";
import type { GoalKind } from "./statementGoals";

/**
 * What came into and went out of the bank account in an average month,
 * read from its statement (#379): the basis for the goal the Goals step
 * starts with. Pure and client-safe; only these two figures are kept with
 * the saved analysis (ADR 0032), never the rows. Amounts are milliunits.
 */
export type CashFlow = {
  /** Money into the bank account a month, card refunds left out. */
  income: number;
  /** Money out of the bank account a month: card charges and everything else. */
  spending: number;
};

/**
 * The bank account's average month. A refund from a card issuer isn't
 * income: it's money that came back from a card the account pays.
 */
export function bankCashFlow(rows: readonly StatementRow[]): CashFlow {
  const months = statementMonthCount(rows);
  let income = 0;
  let spending = 0;
  for (const row of rows) {
    if (row.amount < 0) spending += -row.amount;
    else if (!cardChargeOf(row)) income += row.amount;
  }
  return { income: Math.round(income / months), spending: Math.round(spending / months) };
}

/** How many months of spending the Emergency fund starts at, when there's money left over. */
export const EMERGENCY_FUND_MONTHS = 3;

/**
 * The goal the Goals step starts with, or null when income and spending
 * are about even (within 2% of the income) or nothing went out.
 * More going out than coming in: Pay off a debt, for the shortfall over
 * the statement's months. Money left over: an Emergency fund of
 * EMERGENCY_FUND_MONTHS months of spending. The amount is in whole
 * currency units, rounded up, as the goal form holds it.
 */
export function cashFlowGoal(flow: CashFlow, months: number): { kind: GoalKind; amount: number } | null {
  const gap = flow.income - flow.spending;
  if (flow.spending === 0) return null;
  if (Math.abs(gap) <= flow.income * 0.02) return null;
  const units = (milliunits: number) => Math.ceil(milliunits / 1000);
  return gap < 0
    ? { kind: "payOffDebt", amount: units(-gap * Math.max(1, months)) }
    : { kind: "emergencyFund", amount: units(flow.spending * EMERGENCY_FUND_MONTHS) };
}
