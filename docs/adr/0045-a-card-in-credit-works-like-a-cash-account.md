# A card in credit works like a cash account

ADR 0010 chose to leave each card's running balance out of the budget math,
so spending on a card that was in credit counted as ordinary card spending
and moved money to its Payment Category. On Jan 1 2027 the owner picked
YNAB's rule instead (#386). YNAB's "Credit cards with a positive balance":
a card with a positive balance "works like a checking account". Unfunded
spending on it "will show as cash overspending", money "will not move
automatically to the Credit Card Payment category" until the balance is
negative again, and an overpayment's surplus "will be added to Ready to
Assign".

Each on-budget card's rows are walked in date order (then creation order)
at read time, and each row's part above zero is

```
part = max(0, balance after) - max(0, balance before)
```

- **Spending or a refund** (categorized, uncategorized, or a split's lines
  in proportion): the part is cash activity in that category instead of
  card activity. The category's total activity is unchanged; ADR 0010's
  coverage then treats it as cash, so an unfunded purchase out of the
  positive balance is red cash overspending and funds nothing.
- **A payment** from a cash account: the Payment Category still loses the
  whole payment (so an overpayment turns it red, as in YNAB), and the
  surplus above zero adds to Ready to Assign's "Inflow from debt accounts"
  ([ADR 0044](0044-cash-advances-and-card-to-card-transfers-move-no-money-between-categories.md)).
- **A transfer out** to a cash account: the part that came out of the
  card's own positive balance is taken back off that inflow, since only new
  debt is an inflow from a debt account.
- Income, a starting balance and transfers between cards only move the
  balance.

The walk reads one month past the loaded months, like income, so the
Next-Month Warning sees next month's inflows.

## Consequences

This supersedes ADR 0010's "A card's own balance plays no part" and its
rejected "YNAB's positive-balance rule". Card spending now depends on the
order of a card's rows: editing a date can move money between cash and card
when the card crosses zero, which ADR 0010 avoided on purpose. The budget
page reads every row of each on-budget card once per view.
