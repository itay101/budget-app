# A card opened in debt gets a balance target for that debt

A card or line of credit opened with a negative Starting Balance now gets an
undated Balance target on its Payment Category, for the amount owed, from
the month it opens. The debt itself still stays outside the budget math, as
[ADR 0010](0010-credit-cards-get-a-payment-category-funded-cash-first-per-month.md)
says: Ready to Assign stays the cash in the on-budget accounts, and the
Payment Category starts at zero.

Before this, a budget opened from a bank statement with four cards owing
₪47,905.31 showed no sign of that debt, and the budget said "Every target is
funded". With the target, each card's Payment Category reads as underfunded
until money is assigned to pay it, and the debt counts toward what the month
still needs. The user edits or removes the target like any other.

The target is only written when the card is created (by hand, in the
statement tool or the wizard). Cards that were already open are left as
they are.

## Considered Options

- **Show the debt as overspending in the Payment Category**: rejected by the
  user (#382). It would take the uncovered debt out of the next month's Ready
  to Assign on its own, which isn't how YNAB treats a card's starting debt.
- **Leave it as it was**: rejected because the budget looked fully funded
  while the cards were owed.

A Payment Category with a target can't be removed by moving its card
off-budget (ADR 0010 blocks that while a target exists), so the user removes
the target first.
