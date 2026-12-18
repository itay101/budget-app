/**
 * Split transactions (#244 / ADR 0016): the pure rules for a split's lines,
 * shared by the register's split editor and the save action.
 *
 * Amounts are milliunits everywhere except the form wire format, which,
 * like createTransaction's "amount" field, carries plain decimal numbers
 * that the server converts once with numberToMilliunits.
 */
import { milliunitsToInput, milliunitsToNumber, numberToMilliunits } from "@/lib/money";
import type { UserErrorInfo } from "@/lib/userErrorInfo";

/** The category picker's value for "this transaction is split". */
export const SPLIT_CATEGORY_VALUE = "__split__";

const MIN_SPLIT_LINES = 2;

/** One line as the editor holds it (strings, like the transaction Draft). */
export type SplitLineDraft = {
  categoryId: string;
  /** The other account's id when the line is a Transfer, else "". */
  transferAccountId: string;
  memo: string;
  inflow: string;
  outflow: string;
};

/** One line as the server reads and writes it. */
export type SplitLine = {
  categoryId: string | null;
  transferAccountId: string | null;
  memo: string | null;
  amount: number;
};

export function blankSplitLine(): SplitLineDraft {
  return { categoryId: "", transferAccountId: "", memo: "", inflow: "", outflow: "" };
}

/** A line's signed amount in milliunits; inflow wins if both are set. */
export function splitLineAmount(line: Pick<SplitLineDraft, "inflow" | "outflow">): number {
  const inflow = numberToMilliunits(Number(line.inflow) || 0);
  if (inflow > 0) return inflow;
  const outflow = numberToMilliunits(Number(line.outflow) || 0);
  return outflow ? -outflow : 0;
}

export function splitLineDraftFrom(line: SplitLine): SplitLineDraft {
  return {
    categoryId: line.categoryId ?? "",
    transferAccountId: line.transferAccountId ?? "",
    memo: line.memo ?? "",
    inflow: line.amount > 0 ? milliunitsToInput(line.amount) : "",
    outflow: line.amount < 0 ? milliunitsToInput(-line.amount) : "",
  };
}

/** What's left to put on a line: the total minus the lines so far. */
export function splitRemaining(total: number, lineAmounts: number[]): number {
  return lineAmounts.reduce((left, amount) => left - amount, total);
}

/**
 * Why these lines can't be saved as a split of `total`, or null when they
 * can: at least two lines, each with an amount, adding up exactly.
 */
export function splitLinesError(total: number, lines: Pick<SplitLine, "amount">[]): UserErrorInfo | null {
  if (lines.length < MIN_SPLIT_LINES) return { key: "splitNeedsTwoLines" };
  if (lines.some((line) => line.amount === 0)) return { key: "splitLineNeedsAmount" };
  if (splitRemaining(total, lines.map((line) => line.amount)) !== 0) return { key: "splitLinesMustAddUp" };
  return null;
}

/** The form wire format for a split's lines (decimal amounts). */
export function splitLinesFormValue(lines: SplitLineDraft[]): string {
  return JSON.stringify(
    lines.map((line) => ({
      categoryId: line.categoryId,
      transferAccountId: line.transferAccountId,
      memo: line.memo,
      amount: milliunitsToNumber(splitLineAmount(line)),
    })),
  );
}

function optionalText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/** Reads the "lines" form field back into milliunit lines. */
export function parseSplitLines(value: string): SplitLine[] {
  let raw: unknown;
  try {
    raw = JSON.parse(value);
  } catch {
    throw new Error("Invalid split lines");
  }
  if (!Array.isArray(raw)) throw new Error("Invalid split lines");
  return raw.map((entry: Record<string, unknown>) => ({
    categoryId: optionalText(entry?.categoryId),
    transferAccountId: optionalText(entry?.transferAccountId),
    memo: optionalText(entry?.memo),
    amount: numberToMilliunits(Number(entry?.amount) || 0),
  }));
}
