# The App Admin sees account facts of every user, never what's in a Budget

ADR 0026 made the App Admin a role whose only power was sending App Invites,
with no view of anyone's Budget. The owner then asked for a dashboard to
manage the app's users (#358) before going through onboarding again on his
own account. That needs the App Admin to see who uses the app, so this
widens what the role sees, and only that far. (The owner's pick, Dec 28:
"account facts only".)

## Decision

- **One Manage page**, only for the App Admin (anyone else gets a 404),
  with two tabs: **Users** and **Invites**. The Invites page moves there
  (`/invites` redirects), and the side menu's link becomes Manage.
- **The Users tab shows, for every User:** email, when they joined, their
  last sign-in (read from Supabase Auth's admin user list), how they came
  in, how many Budgets they own, share and have archived, where they stand
  in Getting started, and whether the account was removed.
- **It never shows a Budget's name, currency, amounts, transactions or
  Collaborators.** Counts and saved checklist ticks are facts about the
  account; everything inside a Budget stays its Owner's and Collaborators'.
- **"How they came in"** is read from what the data still holds: a used
  App Invite for their email first, then a Collaborator membership on
  someone else's Budget, otherwise "earlier" (the app's first owner, or
  someone from before App Invites). Accepted Collaborator Invites leave no
  row (ADR 0003), so this can't tell more.
- **Getting started progress** is the saved ticks (#332) of the newest
  Budget they own that isn't an archive: done, hidden part way, a count of
  steps, or not started when they own no such Budget.
- Reading the page writes nothing, and no AuditEntry.

Blocking, removing and starting a user over are later slices of #358, each
recorded where it's built.

## Considered options

- **Also show each Budget's name, currency and Collaborators** — offered;
  not picked, since managing users doesn't need it.
- **Let the App Admin open anyone's Budget** — offered; not picked: it
  would show other people's money.
