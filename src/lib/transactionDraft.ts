// The transaction-editing draft shape TransactionRow and NewTransactionRow
// (see @/components/TransactionsTable) both edit, and the two rules those
// state machines apply to it identically - kept here so a fix only has to
// happen once instead of in both row implementations (#94).

import { numberToMilliunits } from "@/lib/money";
import type { SplitLineDraft } from "@/lib/splitLines";

export type Draft = {
  date: string;
  payeeName: string;
  categoryId: string;
  memo: string;
  inflow: string;
  outflow: string;
};

// Whichever side of a draft's inflow/outflow pair has a value wins
// (inflow taking priority if, invalidly, both are set) - the sign rule
// shared by every place a draft's amount is read.
function signedAmount(inflow: number, outflow: number): number {
  return inflow > 0 ? inflow : outflow ? -outflow : 0;
}

// The signed milliunits amount a draft's inflow/outflow pair currently
// represents - used for TransactionRow's collapsed mobile summary, where
// inflow/outflow aren't separate columns.
export function amountFromDraft(draft: Draft): number {
  return signedAmount(
    numberToMilliunits(Number(draft.inflow) || 0),
    numberToMilliunits(Number(draft.outflow) || 0),
  );
}

// The raw decimal amount (dollars, sign included) a draft's inflow/outflow
// pair represents - what a submit sends the server as the "amount" form
// field. createTransaction/updateTransaction parse that field with
// `Number(...)` and milliunits-convert it themselves (see
// src/app/(app)/accounts/actions.ts), so this deliberately does *not* call
// numberToMilliunits itself - doing so would double-convert and inflate
// every saved amount 1000x.
export function draftAmountInput(draft: Draft): number {
  return signedAmount(Number(draft.inflow) || 0, Number(draft.outflow) || 0);
}

// Payee changes get their own handler (#88): as long as the draft doesn't
// already have a category, setting the payee to one with a remembered
// default category (see payeeLastCategory) fills that category in too,
// rather than leaving the user to reselect what they almost always pick
// anyway. A category the user already chose is never overridden.
export function applyPayeeChange(
  draft: Draft,
  name: string,
  payeeLastCategory: Record<string, string>,
): Draft {
  const defaultCategoryId = payeeLastCategory[name];
  return {
    ...draft,
    payeeName: name,
    categoryId:
      !draft.categoryId && defaultCategoryId
        ? defaultCategoryId
        : draft.categoryId,
  };
}

/** A saved row's draft: its fields, and its lines when it's split (#244). */
export type RowDraft = Draft & { splitLines: SplitLineDraft[] | null };

const sameLines = (a: RowDraft, b: RowDraft) => JSON.stringify(a.splitLines) === JSON.stringify(b.splitLines);

export function sameRowDraft(a: RowDraft, b: RowDraft): boolean {
  return (
    a.date === b.date &&
    a.payeeName === b.payeeName &&
    a.categoryId === b.categoryId &&
    a.memo === b.memo &&
    a.inflow === b.inflow &&
    a.outflow === b.outflow &&
    sameLines(a, b)
  );
}

/**
 * Moves an edit onto newer saved values: what the user changed since `base`
 * stays, everything else becomes `fresh`'s. Without this a row that was open
 * while its transaction changed elsewhere would save the old values back.
 *
 * Inflow and outflow are one amount. Split lines go with the category they
 * stand in for, and edited lines keep the total they were fitted to.
 */
export function rebaseRowDraft(draft: RowDraft, base: RowDraft, fresh: RowDraft): RowDraft {
  const linesEdited = !sameLines(draft, base);
  const categorySource = linesEdited || draft.categoryId !== base.categoryId ? draft : fresh;
  const amountEdited = draft.inflow !== base.inflow || draft.outflow !== base.outflow;
  const amountSource = amountEdited || (linesEdited && draft.splitLines) ? draft : fresh;
  return {
    date: draft.date !== base.date ? draft.date : fresh.date,
    payeeName: draft.payeeName !== base.payeeName ? draft.payeeName : fresh.payeeName,
    memo: draft.memo !== base.memo ? draft.memo : fresh.memo,
    categoryId: categorySource.categoryId,
    splitLines: categorySource.splitLines,
    inflow: amountSource.inflow,
    outflow: amountSource.outflow,
  };
}
