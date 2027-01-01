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
- Only the two monthly figures are kept with the saved analysis
  (ADR 0032), never the rows. An analysis saved before this has none, and
  its Goals step shows no summary.

## Considered options

- **Show the numbers only** — not picked.
- **Also lower the spending targets to fit the income** — not picked:
  the review step already lets each target be changed or left out.
