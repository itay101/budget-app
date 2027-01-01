# Payment Categories take YNAB's two card targets

A Payment Category with no target needs what its card owes
([ADR 0042](0042-a-payment-category-with-no-target-is-underfunded-by-what-its-card-owes.md)).
Someone paying a card down over time needs a smaller monthly figure, and
YNAB offers two card targets for that (its "Intentional credit card
overspending" article): **Pay off balance by date** and **Pay specific
amount each month** (#390, the owner's Jan 1 2027 pick for YNAB parity).

A Payment Category's editor offers only these two, and `setTarget`
refuses any other kind there, and refuses Pay off on any other category:

- **Pay specific amount monthly** is stored as a monthly Set aside
  (ADR 0011): assign that amount each month, on top of the funded card
  spending that moves in by itself.
- **Pay off balance by date** is a new `TargetKind`, `PAY_OFF`, with the
  due month in `dueDate` and no amount (stored as 0). Its monthly ask is
  what the card owes beyond the money that was in the category before
  this month's assignment, spread over the months left to the due month and
  rounded up to the cent like a dated balance:

  ```
  ask  = ceilToCent(max(0, owed - (Available - assigned)) / monthsLeft)
  goal = { have: max(0, Available), of: owed }
  ```

  It follows the card: new unfunded debt raises it, extra payments lower
  it. In a past month, or in next month's Cost to Be Me, there is no card
  balance to read (ADR 0042), so it asks for nothing there.

Either target replaces the card-balance need, as YNAB's Underfunded "will
function on that target instead of your working balance". Targets set on a
Payment Category before this keep working until they're edited.

## Considered Options

- **Pay off as a dated Have a balance of with the card's debt as its
  amount**: rejected because the amount would go stale as the card moves.
- **No card targets, only the card-balance need**: rejected because YNAB
  parity was asked for and paying down over time is a core YNAB use.
