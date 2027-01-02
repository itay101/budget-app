# A loan's paired category targets its monthly debt payment

YNAB gives a loan's paired category a **Debt Payment** target ("Paired
Targets"): the loan's monthly payment, counted toward Underfunded like any
monthly target, so the money for next month's payment is set aside before
it's due. ADR 0050 paired a category with a loan and ADR 0051 pays the
loan from it (Jan 1 2027: "Build all five").

## Decision

When adding a loan creates its paired category and the loan has a monthly
payment, the category gets a target from this month on: a monthly
**Set aside** of the payment, due on the month's last day (ADR 0011). It
asks for the payment each month whatever the balance, and a payment moves
the money out, as YNAB's target does.

The target editor on a loan's paired category offers only YNAB's
**Monthly debt payment**: the amount and the day, saved as that monthly
Set aside. It can be snoozed or removed like any target. The budget row
carries `loanPayment` so the editor knows.

## Consequences

- Underfunded and Auto-Assign include the loan's payment with no extra
  step after adding the loan.
- Changing the loan's monthly payment later doesn't change the target; the
  user edits the target, as with any target.
