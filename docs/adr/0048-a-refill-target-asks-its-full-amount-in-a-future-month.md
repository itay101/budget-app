# A Refill up to target asks its full amount in a future month

ADR 0011's Refill up to counts the Available carried in toward its amount,
in every month. Looking at a month after the current one, that carry-in is
only a projection: there can still be spending before the current month
ends. YNAB's help ("Understanding Target Types", "How to Use Targets")
says a Refill up to target, weekly, monthly, yearly or custom, asks for
the full amount in a future month, and leftover money counts once the new
month begins (the owner's Jan 1 2027 ask for full YNAB target parity).

So when the viewed month is after the current Budget Month, a Refill up
to target treats what's carried in as 0:

- weekly and monthly: the ask is the month's whole amount;
- yearly (and later custom repeats): "still to fund" is the whole amount,
  spread over the months left as before;
- Reduce Overfunding counts only that month's assigned amount over the
  amount;
- next month's Cost to Be Me, read from the current month, does the same.

Set aside, Have a balance of and card targets don't change: Set aside
never counted the carry-in, and a balance target is about the balance.

## Considered Options

- **Keep counting the projected carry-in**: rejected because it shows next
  month as funded before this month's spending is known, which YNAB avoids
  on purpose.
