# A Payment Category with no target is underfunded by what its card owes

ADR 0010 derives a Payment Category's Available from funded card spending,
assignments and payments, and leaves the card's own balance out. So a card
opened with debt, last month's credit overspending, or anything else that
adds to the card without funding it left the Payment Category at zero and
the plan saying every target was funded. YNAB's documentation says
otherwise: its Underfunded alert on a Credit Card Payment category fires
when "the money you have Available to pay your credit card bill is less
than what you owe" (the owner asked for YNAB parity on Jan 1 2027, #384).

From the current month on, a Payment Category with no target in effect
needs what its card owes beyond its Available:

```
owed   = max(0, -cardBalance at the end of the month)   # split lines left out (ADR 0016)
needed = max(0, owed - Available)
ask    = max(0, owed - (Available - assigned))
goal   = { have: max(0, Available), of: owed }
```

It reads like a target: the row shows "have of owed" with "What the card
owes", is Underfunded (amber) while `needed > 0` and Funded once Available
covers the card, and `needed` counts toward the plan's Underfunded total,
the Underfunded filter and Auto-Assign's Underfunded. It never counts in
Cost to Be Me, which YNAB limits to card categories with a target. A
target on the Payment Category replaces it, as YNAB's alert "will function
on that target instead of your working balance".

Past months show no card balance: YNAB's alert appears only in the current
month, and a month's balance can still change with back-dated rows.

Ready to Assign is unchanged. It stays the budget's cash minus what's
assigned; card debt is covered by assigning to the Payment Category, not
taken off Ready to Assign.

## Considered Options

- **A stored target written when a card opens with debt**: rejected
  because it goes stale as soon as the card's balance moves, and covers
  only the starting balance, not later unfunded debt.
- **Showing the debt as overspending in the Payment Category**: rejected
  because YNAB shows it as Underfunded (yellow), and a negative Available
  would read as cash overspending that comes out of next month's Ready to
  Assign.

## Consequences

The budget page reads each on-budget card's balance once per view from the
current month on. A card in credit or at zero owes nothing and shows no
bar.
