# App Invites are sent only by the App Admin, recognised by email

The app is invite-only (#56), and until now every invite was a Collaborator
Invite into someone's Budget, so nobody could invite a person to start a
Budget of their own. Onboarding (#313) adds the **App Invite** for that, and
the owner decided only he may send one (#314). There was no role above Owner,
so this adds one app-level role, the **App Admin**, whose only power is
sending App Invites. It is not a role inside any Budget and gives no view of
anyone's Budget.

## Decision

- **Who is the App Admin:** the email(s) in the `APP_ADMIN_EMAILS`
  environment setting (comma separated, compared without regard to case).
  Not a database role or a column on User: there is one App Admin, they
  rarely change, and a setting can't be granted from inside the app.
- **An App Invite is its own record** (`AppInvite`), not a kind of `Invite`:
  it names no Budget, and accepting it makes no BudgetMembership.
- **Sending** calls `auth.admin.inviteUserByEmail`, as a Collaborator Invite
  does (ADR 0003). Supabase emails the person, in English (#315), and sets
  `invited_at`, which is what the sign-in gate (`src/lib/signInGate.ts`)
  already lets in. So the gate needs no new rule for App Invites.
- **The one-time link** (#315, #323) is the app's own: a random token whose
  SHA-256 hash is stored, never the token. It opens a welcome page and works
  once (the person's first sign-in marks the invite used) for 7 days, longer
  than Supabase's 24-hour email link, because the App Admin may send it on
  WhatsApp and it may be opened late. It only signs in an email Supabase
  invited, so it can't open the app to anyone else.
- **An email that already has an account gets nothing** (#315): any
  signed-in User can already start a Budget from the budget menu.
- **Cancel and resend** work as for Collaborator Invites (#323, ADR 0003):
  cancel deletes the still-unconfirmed Supabase user before the row; resend
  is cancel plus a fresh send, which also makes a new link. Cancelling an
  invite that was already used only removes the row; the person keeps their
  account.
- App Invites are not Budget data, so they write no AuditEntry.

Widened by [ADR 0034](0034-the-app-admin-sees-account-facts-of-every-user.md):
the App Admin now also sees account facts of every User, still nothing
inside anyone's Budget.
