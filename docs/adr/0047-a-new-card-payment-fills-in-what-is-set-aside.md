# A new card payment fills in what's set aside

YNAB's "Credit card payments" article: "The Available amount in your Credit
Card Payment category is the maximum amount you can send", and on the web a
payment fills in "the lower of that amount or the card's cleared balance"
(#388, the owner's Jan 1 2027 pick for YNAB parity).

In an account register's new-transaction row, when the payee becomes a
transfer that pays a card (one side an on-budget card or line of credit,
the other an on-budget cash account) and no amount has been typed yet, the
row asks the server and fills in

```
amount = max(0, min(Payment Category Available this month, -cleared balance))
```

as an inflow in the card's register or an outflow in the cash account's.
The cleared balance counts cleared and reconciled rows, split lines left out
(ADR 0016). Nothing is filled in once an amount is typed, if the payee
changes before the answer arrives, or when there's nothing to pay. It's
only a suggestion: the row saves whatever amount is there.

## Consequences

Choosing a card-payment payee runs one server action that reads the current
month's budget figures. Rows edited in place and the All Accounts register
don't fill anything in.
