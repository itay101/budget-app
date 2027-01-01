# The statement tool opens the bank account with the cards

In the Getting started checklist, "Add your first account" and "Get
suggestions from your bank statement" were two steps. The owner, Jan 1:
"הייתי מצפה שהשלב שנקרא add your first account והשלב שנקרא get suggestion
from your bank statement יהיו בעצם שלב אחד, שבו אני רק מעלה את הבנק סטייטמנט
והוא יודע לעשות את הכל" (one step where he only uploads the bank statement
and the app does everything). Map #367, #370.

## Decision

- **The checklist's second step is "Set up from your bank statement"**. It
  opens the Statement Tool (or picks up a saved analysis, ADR 0032), and
  is ticked once the Budget has an account, like the step it replaces.
  Adding an account by hand stays as a quiet "Add account" under it. The
  separate optional statement step is gone.
- **The cards step opens the bank account too**: a row above the cards
  with the account's name ("Checking", in the Budget's language) and
  today's balance, typed in. It starts ticked when the Budget has no
  account yet and unticked otherwise, so the tool run from the menu on a
  Budget that's set up opens only cards, as before. One press opens the
  bank account as Checking and the cards as Credit Cards, in one
  transaction, add only: a name the Budget has is skipped.
- **The balance is typed, not read from the statement**, and the
  statement's transactions aren't imported: the owner's pick ("יתרה של
  היום, בלי תנועות"). ADR 0028 stands: only the account's name and balance
  reach the server.
- The wizard's Budget keeps its template categories; the review step's
  suggestions are matched to them by name (ADR 0031).

## Considered options

- **Import the statement's transactions into the new account** — offered;
  not picked: it would change ADR 0028 and leave months to categorize.
- **Read the balance from the statement** — not possible: statement rows
  carry no balance column.
