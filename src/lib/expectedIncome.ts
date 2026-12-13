/**
 * Expected Income (CONTEXT.md, #184, ADR 0016): what the user expects to
 * earn in a Budget Month, compared with Cost to Be Me in the Month
 * Summary. Stored as effective-from-month rows like Targets (ADR 0011).
 * Amounts are milliunits (src/lib/money.ts).
 */

import { numberToMilliunits } from "@/lib/money";
import { UserError } from "@/lib/userError";

export interface ExpectedIncomeRow {
  startMonth: Date;
  /** Null: cleared from startMonth on. */
  amount: number | null;
}

/** The latest row starting on or before `month`, or null when there is
 * none or that row cleared it. */
export function effectiveExpectedIncome(rows: readonly ExpectedIncomeRow[], month: Date): number | null {
  let latest: ExpectedIncomeRow | null = null;
  for (const row of rows) {
    if (row.startMonth.getTime() > month.getTime()) continue;
    if (!latest || row.startMonth.getTime() > latest.startMonth.getTime()) latest = row;
  }
  return latest?.amount ?? null;
}

/**
 * The form's amount as milliunits. An empty field clears Expected Income
 * (null). Anything else must be a finite amount of 0 or more.
 */
export function parseExpectedIncomeInput(input: string): number | null {
  const trimmed = input.trim();
  if (trimmed === "") return null;
  const amount = Number(trimmed);
  if (!Number.isFinite(amount) || amount < 0) {
    throw new UserError("expectedIncomeNegative");
  }
  return numberToMilliunits(amount);
}
