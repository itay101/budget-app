# The Goals step starts from the bank account's income and spending

The owner's idea: with about six months of the bank statement, income vs
spending is easy to estimate, so plan the goals around paying down debt or
keeping a positive balance. His pick: "Show it, add one goal". #379.

## Decision

- **Income** is money into the bank account in an average month over the
  statement's months; a refund from a card issuer doesn't count.
  **Spending** is money out of it: card charges and everything else.
- The Goals step shows both and the gap, then **starts with one goal**:
  - more going out than coming in: **Pay off a debt**, for the monthly
    gap times the statement's months;
  - money left over: **Emergency fund**, three months of spending.
  - about even (within 2% of the income), or nothing went out: no goal.
  The goal is an ordinary draft: the user changes or removes it.
- **When more goes out than comes in, the suggested targets close the gap
  gradually** (his pick, "רצונות עד 20%"): each want (eating out,
  shopping, subscriptions, leisure, travel, gifts) is trimmed by the same
  share, enough to close the monthly gap, at most 20%. Essentials (rent,
  bills, food, transport, health and the rest) stay as spent. What the
  trim leaves open, the Pay off a debt goal covers over time. The review
  shows what each trimmed target was.
- Only the two monthly figures are kept with the saved analysis
  (ADR 0032), never the rows. An analysis saved before this has none, and
  its Goals step shows no summary.

## Considered options

- **Show the numbers only** — not picked.
- **Trim every group evenly to match the income** — not picked: a cut to
  rent or bills isn't one a target can make.
- **Wants first, then essentials** — not picked, for the same reason.
