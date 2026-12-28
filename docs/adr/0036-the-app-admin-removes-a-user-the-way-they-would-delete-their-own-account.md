# The App Admin removes a user the way they would delete their own account

The Manage page (#358) lets the App Admin remove a user (the owner's pick,
Dec 28: "block, unblock and remove", removal always confirmed on screen).
"Delete your account" already defines what removing an account means
(ADR 0004, ADR 0005), so Remove reuses it rather than inventing a second
meaning.

## Decision

- **Same removal:** `deactivateUser` (`src/lib/accountRemoval.ts`) is
  shared by "Delete your account" and Remove. The User row is deactivated,
  never removed; the Supabase credentials are deleted; Budgets they own
  outright are soft-deleted with their pending Invites revoked; their
  collaborations elsewhere are dropped. The AuditEntries name the App
  Admin as the actor, since that's who did it.
- **Same refusal:** while the user owns a Budget that has Collaborators,
  Remove is refused, as ADR 0004 already refuses deleting your own
  account. The message names the user's email, not the Budget, since the
  App Admin sees no Budget names (ADR 0034). The owner of that Budget has
  to hand it over or remove its Collaborators first; Block is the way to
  stop them in the meantime.
- **Confirmation:** Remove can't be undone, so its second press waits for
  the user's email to be typed, the same pattern "Delete account" uses.
- **Limits:** not on the App Admin's own account (their own settings have
  "Delete account") and not on an account already removed. A removed user
  stays on the Users tab with status Removed. Their email can be invited
  again later; that makes a new User (ADR 0005).

## Considered options

- **Delete the shared Budget or hand it to a Collaborator** — rejected:
  ADR 0004 rejected both for deleting your own account, and the App Admin
  has no say over a Budget's ownership.
- **A plain second press, as for Block** — rejected for Remove: Block can
  be undone, Remove can't.
