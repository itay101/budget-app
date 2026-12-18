/**
 * How a category's Available figure looks on the budget page (Mint
 * redesign, #292). Money only gets colour when it needs attention or is
 * ready to spend:
 *
 * - `positive`: money to spend, a green chip.
 * - `zero`: nothing left, plain grey text (it used to be green, which
 *   read as "good" on rows that simply had nothing).
 * - `cash`: cash overspending, a red chip (ADR 0010).
 * - `credit`: credit overspending with no cash shortfall, an amber chip.
 *
 * Without the cash/credit split, a negative Available counts as cash.
 */
export type AvailableTone = "positive" | "zero" | "cash" | "credit";

export function availableTone(
  available: number,
  cashOverspending: number | undefined,
  creditOverspending = 0,
): AvailableTone {
  if (available > 0) return "positive";
  if (available === 0) return "zero";
  const cash = cashOverspending ?? -available;
  if (cash > 0) return "cash";
  if (creditOverspending > 0) return "credit";
  return "cash";
}

/** Each tone's chip classes, spelled out in full so Tailwind finds them. */
export const AVAILABLE_TONE_CLASS: Record<AvailableTone, string> = {
  positive: "bg-target-funded-bg text-target-funded-fg",
  zero: "text-neutral-500",
  cash: "bg-target-overspent-bg text-target-overspent-fg",
  credit: "bg-target-credit-bg text-target-credit-fg",
};
