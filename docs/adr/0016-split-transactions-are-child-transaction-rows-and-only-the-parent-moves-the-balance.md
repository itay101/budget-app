# Split transactions are child Transaction rows, and only the parent moves the balance

A transaction can be split into **lines**, each with its own category, memo
and amount, and optionally a Transfer to another account (#244). The lines
always add up to the transaction's amount.

## Decision

Lines are **child `Transaction` rows**: `Transaction.parentTransactionId`
points at the split's parent, and deleting the parent deletes its lines.

- **The parent** keeps the account, date, payee, cleared status and flag,
  and the **total** amount. It has no category. It's the only row of the
  split that moves `Account.balance`.
- **A line** is in the parent's account and has the parent's date. Every
  write that changes the parent's date moves its lines too. A line has its
  own `amount`, `categoryId` and `memo`, and no payee, flag or cleared status
  of its own. A line never moves `Account.balance`. Lines don't nest.
- **Invariant:** the lines' amounts sum exactly to the parent's amount, in
  milliunits, and a split has at least two lines. The app writes a split's
  lines in one database transaction. Collapsing a split to one category
  deletes its lines and makes the parent an ordinary transaction.

### Which rows each query reads

- **Top-level rows only** (`parentTransactionId IS NULL`): the register and
  its counts, bulk select, flag and delete, reconcile, import duplicate
  checks, and Transfer link candidates. A split shows there as one row.
- **Every row with a category:** per-category activity (#135), Delete
  Category's re-pointing and recount
  ([ADR 0012](0012-deleting-a-category-is-a-hard-delete-that-merges-into-a-replacement.md)),
  the delete dialog's counts, Payment Category checks
  ([ADR 0010](0010-credit-cards-get-a-payment-category-funded-cash-first-per-month.md)).
  Lines count there. Parents never do, because they have no category.
- **The payee's last-category suggestion** ignores splits: lines have no
  payee and parents have no category, so a split never becomes a payee's
  suggested category.
- **Uncategorized** (the budget row, its "N need a category" count and the
  Uncategorized filter) leaves split parents out. An uncategorized line
  counts like any uncategorized transaction.
- **A category filter** lists the matching lines as their own rows, so the
  filtered list adds up to that category's Activity.

### Split Transfers

A line can be a Transfer
([ADR 0007](0007-transfers-are-paired-self-linked-transactions-and-on-budget-locks-once-used.md)).
Its counterpart is an ordinary **top-level** row in the other account,
linked to the line through `transferTransactionId`, and that row moves the
other account's balance. ADR 0007's category rule applies to each line: an
on ↔ on line has no category, and an on ↔ off line puts the category on the
on-budget side.

The split owns the pair. The counterpart can't be edited or deleted from the
other account; the register says to edit it from the split. Deleting the
split, or replacing its lines, deletes the counterparts and corrects both
balances.

The existing AFTER DELETE trigger already deletes a deleted row's Transfer
twin and corrects its balance. A new migration replaces its function so
that, when a cascade deletes a line, the line's parent amount drops by the
same amount as the account balance. The invariant then still holds after a
cascade.

## Considered options

- **A separate `TransactionSplit` table** (like YNAB's API subtransactions).
  This keeps the register untouched, but every activity, Ready to Assign,
  Delete Category and filter query would need to union the lines in. A split
  Transfer line would also need its own link to its counterpart, next to
  ADR 0007's. Rejected: child rows reuse the Transfer link and trigger, and
  the category queries count lines unchanged.
- **Lines move the balance and the parent doesn't.** Rejected: the register,
  reconcile and import all read top-level rows, and the parent is what
  they show.

## Consequences

- Any new query over `Transaction` has to choose: top-level rows
  (`parentTransactionId: null`) or category rows (lines included, parents
  excluded by `categoryId`). A query that does neither double-counts
  splits.
- A split can't be a Transfer itself, and an existing Transfer can't be
  split. A Transfer goes on a line instead.
- Not in v1: scheduled splits, splitting at import, and per-line flags,
  payees and cleared status.
