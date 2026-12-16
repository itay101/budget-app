import { RECONCILIATION_ADJUSTMENT_PAYEE, STARTING_BALANCE_PAYEE } from "@/lib/payees";

/**
 * The rules the Payees page (#274, ADR 0020) shares between its server
 * actions and its client: how two names are compared, which payees are
 * locked, and what a Combine is allowed to do. Pure, so both sides agree.
 */

/** Payee names are compared trimmed and case-insensitively (ADR 0020). */
function payeeNameKey(name: string): string {
  return name.trim().toLowerCase();
}

const LOCKED_KEYS = new Set(
  [STARTING_BALANCE_PAYEE, RECONCILIATION_ADJUSTMENT_PAYEE].map(payeeNameKey),
);

/**
 * The payees the app writes itself and finds by name (Starting Balance,
 * Reconciliation Balance Adjustment). They can't be renamed, combined,
 * hidden or deleted, and no other payee may take either name.
 */
export function isLockedPayeeName(name: string): boolean {
  return LOCKED_KEYS.has(payeeNameKey(name));
}

type NamedPayee = { id: string; name: string };

/**
 * The other payee that already has `newName`, if any: renaming onto it
 * would make a second payee of the same name, so the page offers Combine
 * instead.
 */
export function findPayeeNameClash<T extends NamedPayee>(
  payees: readonly T[],
  payeeId: string,
  newName: string,
): T | null {
  const key = payeeNameKey(newName);
  return payees.find((payee) => payee.id !== payeeId && payeeNameKey(payee.name) === key) ?? null;
}

export type CombinePlan<T extends NamedPayee> =
  | { ok: true; keep: T; removed: T[] }
  | { ok: false; reason: "tooFew" | "keepNotSelected" | "notFound" | "locked" };

/**
 * Checks a Combine before it runs: the kept payee must be one of the
 * chosen ones, at least one other must be chosen, every chosen id must be
 * one of `payees` (the Budget's own), and no locked payee may be part of
 * it on either side.
 */
export function planCombine<T extends NamedPayee>(
  payees: readonly T[],
  keepPayeeId: string,
  payeeIds: readonly string[],
): CombinePlan<T> {
  const chosen = [...new Set(payeeIds)];
  if (!chosen.includes(keepPayeeId)) return { ok: false, reason: "keepNotSelected" };
  if (chosen.length < 2) return { ok: false, reason: "tooFew" };
  const byId = new Map(payees.map((payee) => [payee.id, payee]));
  const selected = chosen.map((id) => byId.get(id));
  if (selected.some((payee) => payee === undefined)) return { ok: false, reason: "notFound" };
  const found = selected as T[];
  if (found.some((payee) => isLockedPayeeName(payee.name))) return { ok: false, reason: "locked" };
  return {
    ok: true,
    keep: found.find((payee) => payee.id === keepPayeeId)!,
    removed: found.filter((payee) => payee.id !== keepPayeeId),
  };
}
