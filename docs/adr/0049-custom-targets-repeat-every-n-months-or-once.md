# Custom targets repeat every N months or years, or once

Targets repeated weekly, monthly or yearly (ADR 0011). YNAB's **custom**
target ("Understanding Target Types in YNAB") has an amount and a "Due on"
date, and either repeats every N months or N years or doesn't repeat. The
owner's budget had six targets repeating every 2 or every 6 months that
the app couldn't hold (Jan 1 2027 ask for full YNAB target parity).

## Decision

`TargetCadence` gains `CUSTOM`, and `CategoryTarget` a nullable
`repeatMonths`: the months between due dates (every 2 years is 24), or null
when the target doesn't repeat. `dueDate` is the first due date. The editor
takes 1 to 12 months or years.

Due months are the first due month, then every `repeatMonths` after it.
A period ends in its due month and the next starts the month after, as a
yearly target's cycle does. The first period starts when the row took
effect, or one period before the first due month if that's earlier, so a
far-off first due date is spread over every month until then.

This month's ask is what's still to fund this period, spread over the
months left to its due month (counting this one) and rounded up to the
cent:

- **Set aside (another)** counts what was assigned earlier this period,
  not the balance, so last period's leftover and this period's spending
  don't change it (as ADR 0011's yearly Set aside);
- **Refill / Fill up to** counts the Available carried in, or nothing in a
  future month (ADR 0048).

A custom target that doesn't repeat asks for nothing after its due month:
it's no longer in effect from the month after, so there's nothing to
snooze or remove. Like YNAB, only a custom target that doesn't repeat can
be **Have a balance of**, which stays the existing `BALANCE` kind (its due
date's month is stored, or none).

The editor follows YNAB's layout: Weekly / Monthly / Yearly / Custom tabs,
the amount and its date (a monthly target defaults to the last day of the
month, stored as day 31), Custom's Repeat switch with "every N months or
years", and "Next month (week, year, time) I want to: Set aside another /
Refill up to". A Payment Category keeps its two card targets (ADR 0043).

## Considered Options

- **Every N for every cadence (weeks too)**: rejected because YNAB has no
  every N weeks; its help suggests a weekly amount divided by N.
- **A repeat unit column (months or years) beside a count**: rejected
  because a count of months says the same with one column; whole years
  show as years.
- **Keep one-time custom targets as dated balances**: rejected because a
  balance isn't meant to be spent from before its due date, while YNAB's
  one-time Set aside and Fill up to are spent as you go.
