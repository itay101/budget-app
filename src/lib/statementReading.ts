import { guessColumn, HEADER_HINTS, type DateOrder } from "./importParsing";
import { buildImportPreview, type ColumnMapping } from "./importPreview";
import { numberToMilliunits } from "./money";
import { isAccountNameTaken, suggestedCardName, type FoundCard, type StatementRow } from "./statementCards";

/**
 * The Statement Tool's reading step (#342): from a parsed file to the rows
 * the rest of the tool works on, with File Import's own parsing. Pure and
 * client-safe; the file never leaves the browser (docs/adr/0028).
 */

/** Where a file's header row is and how its columns map, as the mapping step edits them. */
export type ReadingSettings = {
  headerRowIndex: number;
  mapping: ColumnMapping;
  dateOrder: "auto" | DateOrder;
};

/** File Import's header-name guesses for one header row. */
export function heuristicMapping(headerRow: string[]): ColumnMapping {
  const inflow = guessColumn(headerRow, HEADER_HINTS.inflow);
  const outflow = guessColumn(headerRow, HEADER_HINTS.outflow);
  return {
    date: guessColumn(headerRow, HEADER_HINTS.date),
    payee: guessColumn(headerRow, HEADER_HINTS.payee),
    memo: guessColumn(headerRow, HEADER_HINTS.memo),
    amountMode: inflow !== null || outflow !== null ? "split" : "single",
    amount: guessColumn(headerRow, HEADER_HINTS.amount),
    inflow,
    outflow,
  };
}

/**
 * Every data row under the header that parses with `settings`; a row that
 * doesn't is left out. `flipSign` is for a card statement, whose single
 * amount column shows a purchase as a plain positive number (File Import
 * flips the same way for a card account).
 */
export function readStatementRows(table: string[][], settings: ReadingSettings, flipSign = false): StatementRow[] {
  return buildImportPreview({
    dataRows: table.slice(settings.headerRowIndex + 1),
    mapping: settings.mapping,
    dateOrder: settings.dateOrder,
    flipSign,
  })
    .filter((r) => !r.error)
    // The preview's amounts are in currency units (File Import converts on
    // the server); the Statement Tool works in milliunits like the rest.
    .map((r) => ({ date: r.date, payeeName: r.payeeName, memo: r.memo, amount: numberToMilliunits(r.amount) }));
}

/** The first and last dates the rows cover (yyyy-mm-dd), or null with no rows. */
export function statementSpan(rows: readonly StatementRow[]): { first: string; last: string } | null {
  if (rows.length === 0) return null;
  const dates = rows.map((r) => r.date).sort();
  return { first: dates[0], last: dates[dates.length - 1] };
}

/** A card as the cards step edits it. `found` is null for one the user added. */
export type CardDraft = {
  key: string;
  found: FoundCard | null;
  included: boolean;
  name: string;
  owed: string;
};

/**
 * The cards step's starting list: each found card under its suggested name,
 * ticked unless the Budget already has an account of that name.
 */
export function initialCardDrafts(
  found: readonly FoundCard[],
  locale: string,
  accountNames: readonly string[],
): CardDraft[] {
  return found.map((card) => {
    const name = suggestedCardName(card, locale);
    return { key: card.key, found: card, included: !isAccountNameTaken(name, accountNames), name, owed: "" };
  });
}

/** The ticked cards with a name that the Budget doesn't have yet, as the open action takes them. */
export function cardsReadyToOpen(
  drafts: readonly CardDraft[],
  accountNames: readonly string[],
): { name: string; owed: number }[] {
  return drafts
    .filter((c) => c.included && c.name.trim() && !isAccountNameTaken(c.name, accountNames))
    .map((c) => ({ name: c.name.trim(), owed: Number(c.owed) || 0 }));
}

/**
 * The cards whose spending the next steps look at: each found card that's
 * open or being opened, and each card the user added and named. A found
 * card the user unticked is left out (it may not be a card).
 */
export function cardsForSpending(
  drafts: readonly CardDraft[],
  accountNames: readonly string[],
): { key: string; name: string }[] {
  return drafts
    .filter((c) => c.name.trim() && (c.included || isAccountNameTaken(c.name, accountNames)))
    .map((c) => ({ key: c.key, name: c.name.trim() }));
}
