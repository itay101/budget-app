# Loans get monthly interest and escrow, and payments come from the paired category

YNAB's loan accounts ("Loan Accounts: A Guide") add the month's interest
to the loan by themselves, and it can be edited to match the lender. A
payment is covered by interest and escrow first, then principal, and
Record Payment moves the money from a cash account, out of the loan's
paired category. ADR 0050 gave loans a rate, a monthly payment, escrow and
a paired category (Jan 1 2027: "Build all five").

## Decision

Each month, a loan gets an **Interest Charge** row for that month's
interest, and a mortgage an **Escrow and Fees** row for its escrow, both
dated the month's first day. Interest is what was owed at the end of the
month before (the loan's own rows, split lines left out) times the yearly
rate over twelve, rounded to the cent. They're ordinary off-budget rows,
so the user can change one to match the statement.

Charges start the month after the loan opened. `Account.interestChargedThrough`
holds the last month charged; each month is a compare-and-set on it in its
own transaction, as scheduled transactions are entered (ADR 0015), so two
page loads never charge a month twice. They run wherever due scheduled
transactions are entered, before a balance is read, with the budget owner
as the actor. A closed loan isn't charged.

**Record payment** on a loan's page transfers an amount (the monthly
payment, filled in) from one of the budget's on-budget accounts to the
loan, dated today unless changed. The on-budget side takes the paired
category (ADR 0007's rule that money leaving the plan for an off-budget
account takes a category); with no paired category it's left
uncategorized.

Because the month's interest and escrow are already on the loan when the
payment arrives, the payment pays them first and the rest lowers the
principal, as YNAB does.

The loan's page shows its rate, monthly payment, escrow and paired
category under its name.

Off-budget rows never need a category, so the Uncategorized filter, and
the "N need a category" count that reads it, only look at on-budget
accounts. Without that, every loan's interest, escrow and the loan side of
each payment would ask to be categorized.

## Consequences

- The balance a loan shows grows by its interest each month until a
  payment comes in, like the lender's statement.
- The debt payment target and the payoff simulator build on the same rate
  and payment in later changes.
- The new column runs on the shared dev database when the preview builds.
