# Deleting a closed account removes it and all its transactions

Closing an account keeps its history: its transactions stay, so whatever
they put into Ready to Assign, or left uncategorized, keeps counting. Until
#335 Close was the only way to take an account away, so a closed account
still showing in Ready to Assign read as a bug to the owner, who had meant
to delete it.

The owner's call (Dec 19): Close stays as it is, and Delete is a separate,
explicit step that takes the account out of the plan entirely.

- Only a **Closed** account can be deleted (close first, as in YNAB). The
  sidebar's "Edit account" popover offers Delete on a closed account,
  behind typing the account's name.
- Deleting removes the account's transactions, split lines included, its
  schedules (ADR 0015) and its Payment Category (ADR 0010). Ready to
  Assign, Available and the Uncategorized notice stop counting them.
- A **Transfer** goes as a pair, as when a Transfer is deleted by hand
  (#138): the other account's row is deleted and that account's balance
  moves back. A row that is a line of a split in another account refuses
  the delete (ADR 0016); edit that split first.
- A card's Payment Category is still refused while it holds assignments or
  a target (ADR 0010), so money assigned there isn't silently released.
- Every deleted row and the account itself get an `AuditEntry` (ADR 0002).

The work is `deleteClosedAccount` (`src/app/(app)/accounts/deleteAccount.ts`),
behind the `deleteAccount` server action.

## Considered options

- **YNAB's Close (zero the balance with an adjustment on close)** —
  rejected by the owner: a closed account keeping its history is fine;
  removing it is what Delete is for.
- **YNAB's Delete (only an account with no transactions)** — rejected: the
  owner expects Delete to remove the transactions, not to make them be
  deleted one by one first.
- **Keep the other side of a Transfer as an ordinary row** — rejected: it
  would have no payee and, between two on-budget accounts, no category, so
  it would turn into uncategorized money in the plan.
