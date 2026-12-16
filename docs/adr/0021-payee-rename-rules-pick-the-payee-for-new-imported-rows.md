# Payee rename rules pick the payee for new imported rows

File Import makes a Payee from the bank's text on each row. Bank text
changes from row to row ("WOLT TLV 1234", "WOLT TLV 5678"), so every import
added payees that had to be fixed by hand or combined on the Payees page
(ADR 0020). YNAB's payee rename rules say once that such names belong to
one payee (#240, Phase D). #276 adds them.

## Decision

### A rule belongs to a payee

A Payee Rename Rule (`PayeeRenameRule`) belongs to one payee: "when an
imported payee name **is / contains / starts with / ends with** this text,
use this payee". Rules are added, edited and removed from the payee's row on
the Payees page. The text is stored as typed; matching never depends on it
being lower case.

### Matching

Both the rule's text and the imported name are compared trimmed, with runs
of spaces collapsed to one and without regard to case, so "WOLT  TLV" and
"wolt tlv" are the same. The matcher is pure (`src/lib/payeeRenameRules.ts`)
so the Payees page and the import read the same rules.

When several rules match one name, an "is" rule wins, then the rule with the
longest text, then the oldest rule. The same text can't be used twice for the
same kind anywhere in the Budget, because only one of the two could ever
win: adding it is refused, naming the payee that already has it.

### What a rule changes

A rule only picks the payee of a row a File Import creates, and of the row
an undone Import Match brings back. Nothing else moves:

- A row that merges into a transaction the user entered (Import Match,
  ADR 0019) keeps that transaction's payee.
- Existing transactions are never rewritten, and a payee the user sets by
  hand on an imported row stays.
- The bank's text is still stored on the row as `importedPayeeName`, so
  duplicate detection on a re-import still finds the row.
- A rule may point at a Hidden Payee. The row uses it and it stays hidden,
  as an imported name does (ADR 0020).

When no rule matches, the import makes or reuses a payee from the bank's
text, as before.

### Payees with rules

- The built-in payees (ADR 0020) can't have rules: the app finds them by
  name, and an import landing on one would read as a starting balance or a
  reconciliation adjustment. Transfers have no Payee row (ADR 0007).
- Combining payees moves the rules of the removed payees to the one that
  stays.
- Deleting an unused payee deletes its rules too, and its confirm button
  says how many.

Every rule written, moved or deleted gets its own audit entry
(`PAYEE_RENAME_RULE`, ADR 0002).

## Consequences

- An import reads the Budget's rules once and keeps one lookup per distinct
  bank text, so long files don't query per row.
- Rules are kept per Budget; nothing is shared between Budgets.
- Not in this change: offering to make a rule when the user renames the
  payee of an imported row, and setting a category by rule.
