# A loan's page has YNAB's payoff simulator

YNAB's loan accounts have a payoff simulator ("Loan Accounts: A Guide"):
change the monthly payment or add a one-time extra payment to see the
payoff date and the interest saved, or pick a date to see the payment it
takes. He picked the full version, with the simulator, one rate like
YNAB (Jan 1 2027: "Full, with simulator", "One rate, like YNAB").

## Decision

A loan's page shows a **Payoff simulator** while the loan is open and owes
money. It has three fields, none of them saved: the monthly payment (the
loan's, filled in), a one-time extra payment and a "Pay off by" month.

It works month by month the way ADR 0051 charges the loan: each month adds
interest on what's owed, rounded to the cent; the payment minus escrow
pays it, and the rest lowers the principal. The extra payment goes
straight to principal now.

- At the payment, it shows the months to payoff, the month it's paid off
  (this month's payment counting as the first) and the interest until
  then, or says the payment never covers the interest.
- With an extra payment, it shows the interest and months it saves.
- With a month, it shows the smallest payment (to the cent, escrow added
  back) that pays the loan off by then: the annuity payment rounded up,
  then raised a cent at a time until the month-by-month run agrees.

The math is pure, in `src/lib/loanPayoff.ts`.

## Consequences

- One rate for the whole loan, like YNAB; a rate change means editing the
  loan.
- The simulator reads the loan's current balance, so it follows each
  month's interest and payments.
