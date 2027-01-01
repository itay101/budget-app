import type { TargetNeed } from "@/lib/targets";

/**
 * What a card owes for its Payment Category (ADR 0042): the negative part
 * of the card's balance at the end of the viewed month. A card in credit
 * or at zero owes nothing.
 */
export function cardOwed(balance: number): number {
  return Math.max(0, -balance);
}

/**
 * A Payment Category with no target (ADR 0042, YNAB's Underfunded alert):
 * it needs whatever the card owes beyond its Available. The ask is what
 * the card owes beyond the money that was there before this month's
 * assignment, so assigning the shortfall clears it. Null when the card
 * owes nothing, so the row shows no bar.
 */
export function cardBalanceNeed(input: { owed: number; available: number; assigned: number }): TargetNeed | null {
  const { owed, available, assigned } = input;
  if (owed <= 0) return null;
  return {
    ask: Math.max(0, owed - (available - assigned)),
    needed: Math.max(0, owed - available),
    goal: { have: Math.max(0, available), amount: owed },
  };
}
