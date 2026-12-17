/**
 * Parsing the REST API's path and query parameters (#278, ADR 0022), in
 * YNAB's formats. Pure, so each rule is unit tested.
 */
import { currentBudgetMonth, parseBudgetMonth, parseIsoDate } from "@/lib/budgetMonth";
import { badRequest } from "@/lib/api/errors";

/** A `{month}` path segment: `current`, or a date in the month (YNAB sends
 * the 1st, YYYY-MM-01; YYYY-MM is accepted too). Returns the Budget Month,
 * or throws 400. */
export function parseApiMonth(input: string, now: Date = new Date()): Date {
  if (input === "current") return currentBudgetMonth(now);
  const day = parseIsoDate(input);
  const month = day ? parseBudgetMonth(input.slice(0, 7)) : parseBudgetMonth(input);
  if (!month) throw badRequest("month must be 'current' or a date like 2026-12-01");
  return month;
}

export type TransactionType = "uncategorized" | "unapproved";

export type TransactionListParams = {
  sinceDate: Date | null;
  type: TransactionType | null;
};

/** `since_date` and `type` on a transactions list. Unknown values are 400,
 * as YNAB does; `last_knowledge_of_server` is accepted and ignored. */
export function parseTransactionListParams(searchParams: URLSearchParams): TransactionListParams {
  const since = searchParams.get("since_date");
  const sinceDate = since ? parseIsoDate(since) : null;
  if (since && !sinceDate) throw badRequest("since_date must be a date like 2026-12-01");

  const type = searchParams.get("type");
  if (type && type !== "uncategorized" && type !== "unapproved") {
    throw badRequest("type must be 'uncategorized' or 'unapproved'");
  }
  return { sinceDate, type: (type as TransactionType | null) ?? null };
}

/** YNAB's boolean query values. */
export function parseBooleanParam(value: string | null): boolean {
  return value === "true" || value === "1";
}
