/**
 * The amount a new card payment fills in (ADR 0047, YNAB's "the lower of
 * that amount or the card's cleared balance"): the card's Payment Category
 * Available, but never more than the cleared balance the card owes, and
 * never below zero. Milliunits.
 */
export function suggestedCardPayment(available: number, clearedBalance: number): number {
  return Math.max(0, Math.min(available, -clearedBalance));
}

/**
 * Which side of a transfer is the card being paid, or null when it isn't a
 * card payment: one side an on-budget card or line of credit, the other an
 * on-budget cash account. `inflow` means the register is the card's, so the
 * payment arrives as an inflow; `outflow` means it leaves a cash register.
 */
export function cardPaymentSide(
  register: { id: string; onBudget: boolean; debt: boolean },
  other: { id: string; onBudget: boolean; debt: boolean },
): { cardId: string; direction: "inflow" | "outflow" } | null {
  if (!register.onBudget || !other.onBudget || register.debt === other.debt) return null;
  return register.debt ? { cardId: register.id, direction: "inflow" } : { cardId: other.id, direction: "outflow" };
}
