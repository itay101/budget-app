# Cash advances and card-to-card transfers move no money between categories

ADR 0010 made a Payment Category's activity "minus every on-budget Transfer
into the card, plus every on-budget Transfer out of it (a cash advance)". So
a cash advance moved money into the card's Payment Category by itself, and
a transfer from one card to another moved money from one Payment Category to
the other. YNAB does neither (#385, the owner's Jan 1 2027 pick for YNAB
parity):

- A cash advance: "The Credit Card Payment category Available remains
  unchanged", and Ready to Assign goes up because the money lands in a cash
  account, shown in its breakdown as "Inflow from Debt Account".
- A balance transfer: "Money won't move automatically with the transfer";
  the person moves money between the two Payment Categories themselves.

Now only a **payment** changes a Payment Category's activity: the card
side of an on-budget transfer into the card from an account that isn't a
card or line of credit. A transfer out of a card, to a cash account or to
another card, changes no category. The cash side of an on-budget transfer
from a card or line of credit into a cash account is added to Ready to
Assign in the month it's dated, as its own Breakdown line, "Inflow from
debt accounts" (and to next month's figure in the Next-Month Warning).

What the card owes goes up by the advance or the transferred balance, so the
card's Payment Category shows it as Underfunded
([ADR 0042](0042-a-payment-category-with-no-target-is-underfunded-by-what-its-card-owes.md))
until money is assigned or moved to it.

## Consequences

Both rules are read-time query filters: past months recompute, and nothing
stored changes. `paymentCategoryActivity` still takes a signed transfer
total; the budget query now sends it only payments.
