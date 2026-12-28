# Starting a user over archives their budgets and asks the start question again

The owner wants to go through onboarding again on his own account, and to
be able to do the same for anyone (#358). His pick, Dec 28: "start over
without losing anything", over only showing the checklist again or
deleting the account and inviting it afresh.

## Decision

- **Start over** on the Manage page's Users tab turns every Budget the
  user owns that isn't already an archive into one, the way a Fresh Start
  archives its old Budget (ADR 0030): renamed "<name> (Archived
  YYYY-MM-DD)" in the user's Locale, `archivedAt` set. Nothing is deleted
  or moved: transactions, Collaborators, pending Invites and Scheduled
  Transactions stay on the archive, which keeps working as the Budget did
  (unlike a Fresh Start, there's no new Budget for the schedules to move
  to).
- **`User.startOverAt`** marks the user as started over, and their default
  Budget is cleared. While it's set, `getCurrentBudget` sends them to
  /start before anything else, and /start asks even though archives or
  other people's Budgets are still in reach. Answering makes a new Budget
  from the usual first-Budget template with the Getting started checklist
  showing; it counts only a Budget of their own that isn't an archive, so
  a Budget they share doesn't stand in for it. Answering clears the mark
  and makes the new Budget their default.
- **The App Admin may start their own account over**, since it loses
  nothing; it's the one action on their own row, and their next page is
  the start question. A removed account can't be started over.
- **Confirmation:** a second press that says how many Budgets move to the
  archive. No typed confirmation, since nothing is deleted.
- Audited as an "archived" BUDGET entry per Budget, with the App Admin as
  the actor and `startedOver` in the diff.

## Considered options

- **Only show the Getting started checklist again** — offered; not picked.
- **Delete the account and send a new App Invite** — offered; not picked:
  it loses the data.
- **Move the schedules to the new Budget, as a Fresh Start does** —
  rejected: the new Budget comes from a template and has none of the
  accounts they belong to.
