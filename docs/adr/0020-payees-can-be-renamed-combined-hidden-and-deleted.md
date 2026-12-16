# Payees can be renamed, combined, hidden and deleted

A Payee was created the first time a name was typed on a transaction
(`findOrCreatePayee`) and then never changed. A typo, or the same shop
under two spellings ("AMZN Mktp" and "Amazon"), stayed in the payee
suggestions for good, and the only fix was editing every transaction.
YNAB's Manage Payees lets a person rename, combine and hide payees (#240,
Phase D). #274 adds it.

## Decision

### Where

A Payees page at `/payees`, reached from a "Manage payees" link on the
account register (single account and All Accounts). There's no sidebar
item: payees are a maintenance chore, not a place people go daily.

### Rename

Renaming changes `Payee.name` only. Transactions point at the payee by id,
so every row that uses it shows the new name at once.

Names are compared trimmed and case-insensitively. Renaming a payee onto a
name another payee already has doesn't make a second payee of that name:
the action refuses and returns the other payee, and the page offers to
Combine the two instead.

### Combine

Combine takes two or more payees and the one to keep. Every Transaction
(split lines included, ADR 0016: they're Transaction rows) and every
Scheduled Transaction that used one of the others moves to the kept
payee, and the others are deleted. Transfers have no payee row (ADR 0007),
so they're never touched.

Audit (ADR 0002): one TRANSACTION or SCHEDULED_TRANSACTION "updated" entry
per moved row (`payeeId: [old, kept]`), and one PAYEE "combined" entry per
removed payee recording its name and `combinedIntoPayeeId`.

Combining changes no amount, so no balance, Available or Ready to Assign
moves.

### Hidden Payee

`Payee.hidden` (boolean, default false). A hidden payee leaves the payee
suggestions in the register and the scheduled-transaction editor, and the
Payees page lists it under Hidden. Its transactions keep showing its
name. Typing a hidden payee's exact name on a transaction reuses it and
un-hides it, since the person evidently still uses it (audited as a PAYEE
update). A File Import reuses a hidden payee without un-hiding it: a
bank's name on an imported row isn't the person choosing that payee.

### Delete

Only a payee with no transactions and no Scheduled Transactions can be
deleted. Anything else is Combined or Hidden instead, so a deletion never
leaves a transaction without its payee.

### Built-in payees are locked

"Starting Balance" and "Reconciliation Balance Adjustment"
(`src/lib/payees.ts`) are written by the app and found by name in queries
(e.g. the transactions view leaves Starting Balance rows out of spending).
They can't be renamed, combined, hidden or deleted, and no other payee can
be renamed to either name.

A payee can't be renamed to a name that starts with "Transfer: " either,
because `parseTransferPayeeName` would read it as a transfer.

### No unique constraint

Existing budgets may already hold two payees whose names differ only in
case. A unique index would fail on them, so uniqueness stays an app rule
(rename refuses a clash) and Combine is how the person cleans up the
duplicates that already exist.

## Consequences

- Payee rules on import (YNAB's "rename on import", Phase D) are a
  separate change; this one only manages the payees that exist.
- `getPayeeLastCategories` (#88) is keyed by name, so a rename or Combine
  carries the payee's default category with it on the next page load.
