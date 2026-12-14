# Imported transactions match existing rows and wait unapproved

File Import used to skip only exact duplicates (same date, amount and payee
name). A transaction entered by hand a few days before the bank posted it,
or under another payee name, came in as a second copy. Nothing marked
imported rows as new, so there was no review step. `Transaction.approved`
existed for this but nothing read or wrote it (#240, Phase B). #272 adds
YNAB's import match and approve queue.

## Decision

### Matching

Each imported row is matched to at most one existing transaction in the
same Account, by the pure `matchImportRows` (`src/lib/importMatch.ts`), so
bank sync (Phase G) can reuse it whatever the rows' source.

- **Candidates:** top-level rows (never a split line, ADR 0016) in that
  Account that are Uncleared, have never been imported and aren't already
  matched. Entered Scheduled Transactions count (ADR 0015: only entered rows
  exist as transactions). Each side of a Transfer matches on its own
  Account (ADR 0007).
- **Rule:** the same amount in milliunits, and dates at most
  `MATCH_WINDOW_DAYS` (10) apart. Among several, the closest date wins,
  then the earlier date, then the earlier-created row. A candidate is used
  once per import; rows are matched in file order.
- **A match merges into the existing row.** It keeps its date, payee,
  category, memo and flag, becomes Cleared and Unapproved, and records the
  import (below). No new row is written, so no balance changes.
- **Unmatched rows** are created as before, but arrive Cleared and
  Unapproved.

### What an import stores

Every imported row, new or matched, keeps the file's values in nullable
columns: `importedDate`, `importedPayeeName`, `importedMemo`,
`importedAmount`. A matched row
also gets `matchedAt`. `importedDate IS NOT NULL` is what "imported" means.

- **Re-importing a file adds nothing.** The duplicate check compares a row
  with both an existing transaction's own date, amount and payee and its
  stored imported date, amount and payee, so a matched row is still found after its import.
- **Unmatch** splits a match back into two rows: the existing row goes back
  to how it was (Uncleared, approved, no import columns) and a new row is
  created from the stored imported values, Cleared and Unapproved. That's
  the only balance change: the new row's amount. Unmatch re-checks that the
  row is still an unreconciled match in the same write, so a second Unmatch
  of the same row (two tabs, a retry) changes nothing.

### Approval

Imported rows arrive with `approved = false`. Approval is a **review
marker only**: an Unapproved row counts in the Account balance, Available
and Ready to Assign like any other, as in YNAB. The register marks
Unapproved rows; a row can be approved alone, and every Unapproved row on
the page at once. Approving changes nothing else. Rows entered by hand or
by a Scheduled Transaction stay approved. Approve and unmatch are audited
as `TRANSACTION` updates.

## Consequences

- One migration adds four nullable columns; no backfill. Existing rows
  count as never imported, so they're match candidates for the next import.
- `loadTransactionsView`'s `toTransactionInput` lists fields explicitly, so
  the new ones are added there.
- Editing a matched row's payee, date or amount afterwards doesn't touch the
  stored imported values; Unmatch still recreates the row as the file had it.
