import { ceilDiv, milliunitsToNumber } from "@/lib/money";

/**
 * Value-axis ticks for a money chart, in integer milliunits (AGENTS.md):
 * 0, then even steps of 1, 2 or 5 × a power of ten whole units, up to the
 * first tick at or above `max`. At most `target` steps, so the gridlines
 * land on clean round numbers ($0, $5,000, $10,000…) rather than on the
 * data's own maximum.
 */
export function axisTicks(max: number, target: number = 4): number[] {
  if (!Number.isSafeInteger(max) || max <= 0) return [0];
  if (!Number.isSafeInteger(target) || target <= 0) {
    throw new RangeError(`axisTicks needs a positive whole number of steps, got ${target}`);
  }
  const raw = ceilDiv(max, target);
  let magnitude = 1_000; // one whole unit
  while (magnitude * 10 <= raw) magnitude *= 10;
  const step = [1, 2, 5, 10].map((f) => f * magnitude).find((s) => s >= raw)!;
  const steps = ceilDiv(max, step);
  return Array.from({ length: steps + 1 }, (_, i) => i * step);
}

/** A short axis label for a tick: "$0", "$500", "$12K", "$1.5M". */
export function formatAxisMilliunits(milliunits: number, currency: string = "USD"): string {
  const label = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    notation: "compact",
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  }).format(milliunitsToNumber(milliunits));
  return `⁦${label}⁩`;
}
