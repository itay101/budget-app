# All Accounts replaces the Accounts page

The app had two account pages: Accounts, a table for each account's name,
type, on-budget box and Closed box, and All Accounts, the register of
every account's transactions. YNAB has only the second; each account is
edited from its own menu. Once the type decides on budget (ADR 0050),
the table's on-budget box only showed what the type said, and every
account gets a Starting Balance row when it opens, so its type select was
locked for nearly every account. On Jan 2 2027 the user asked for All
Accounts to replace the Accounts page ("Remove it, update the tests").

## Decision

- The sidebar's Accounts link is gone. All Accounts stays in the sidebar
  above the account groups (Jan 1 2027: "All Accounts should stay as a
  sidebar page").
- `/accounts` redirects to `/accounts/all`, so old links and bookmarks
  still work. The account page's and Payees page's back links say
  All Accounts.
- Each account's pencil opens Edit account, which now holds everything the
  table did: the name, the type (grouped like Add account), whether that
  type is on or off budget, and Close or Reopen. The type select is
  disabled once the account has any transaction, with the reason, the
  same rule updateAccount enforces. The link to the old page is gone.
- Deleting a closed account from its own page lands on All Accounts.

## Consequences

- There's one place to edit an account, and it's next to the account.
- The on-budget total the old page showed isn't shown anywhere; the
  sidebar's Cash and Credit group totals and Ready to Assign cover it.
