# Account types follow YNAB's groups, and loans carry their details

YNAB groups its account types ("Account Types (Cash, Credit, Loan, and
Tracking)"): Cash (checking, savings, cash) and Credit (credit card, line
of credit) are on budget; Loan (mortgage, auto, student, personal, medical
and other debt) and Tracking (Asset for investments, Liability for other
debts) are off budget. The app had the on-budget types, an on-budget
"Other", no Liability or loan types, and a separate On budget switch, so a
tracking account could only be made by adding one and unticking it
(Jan 1 2027 ask: "Look into YNAB documentation for which account types are
on budget and which are not and add the missing types"; his pick: "Type
decides, like YNAB"). Loan accounts with a rate and a monthly payment were
asked for the same day ("Full, with simulator", "One rate, like YNAB").

## Decision

`AccountType` gains `LIABILITY` and the six loan types. `OTHER` keeps its
stored name and becomes YNAB's **Asset** (the API already called it
`otherAsset`); `LIABILITY` is `otherLiability`.

The **type decides** whether an account is on budget: Cash and Credit
types are, Loans and Tracking types aren't. A new account takes its status
from its type, a type change (possible only before the account has
transactions, ADR 0007) carries its status with it, and on budget can't be
changed on its own. Accounts from before this keep their status (say an
off-budget card) until their type changes. An on-budget Asset account with
no money in it (every transaction zero, no transfer, no schedule) moves off
budget in the migration; one with money stays, since moving it would change
Ready to Assign.

A **loan** is off budget and stores what's owed as a negative balance,
whatever sign was typed. It carries a yearly `interestRate` (thousandths
of a percent: 4.25% is 4250), the lender's `minimumPayment` and, for a
mortgage only, the `escrow` and fees inside each payment (milliunits a
month). Escrow can't be more than the payment.

A loan can be **paired** with one category (`Category.loanForAccountId`,
unique), where the money for its payments is assigned. Adding a loan can
create that category, named after the loan, in an ordinary "Loan Payments"
group. Unlike a card's Payment Category (ADR 0010) it's a normal category
the user can rename, move or hide, and deleting the loan leaves it
unpaired.

The sidebar gets a **Loans** group between Credit and Tracking, and Add
account groups its types under Cash, Credit, Loans and Tracking. The
Getting started account form offers only Cash and Credit types.

## Consequences

- A tracking account is made by picking Asset or Liability, and a loan by
  picking its type; neither touches Ready to Assign.
- Payments from the paired category, the monthly interest charge, the debt
  payment target and the payoff simulator build on these fields in later
  changes.
- The new enum values break other branches' previews on the shared dev
  database until this merges.
