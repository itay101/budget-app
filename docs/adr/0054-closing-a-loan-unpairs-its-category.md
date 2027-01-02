# Closing a loan unpairs its category

YNAB unpairs a loan's category when the loan account is closed ("Loan
Accounts: A Guide"): the category stays as an ordinary one. ADR 0050
paired a category with a loan (Jan 1 2027: "Build all five").

## Decision

When a loan account is closed, its paired category's `loanForAccountId`
is cleared, audited, in the same transaction as the close. The category
keeps its money, its target and its history, and stays where it is, so
the user can spend what's left, move it or hide the category. Reopening
the loan doesn't pair the category again. Deleting a loan already leaves
its category unpaired (the foreign key sets it null, ADR 0050).

A closed loan gets no more monthly interest (ADR 0051), and its page shows
neither Record payment nor the simulator.

## Consequences

- A loan's payments category never points at a closed account.
- Pairing a category with a loan after it's been added, or pairing an
  existing category, is left for a later change.
