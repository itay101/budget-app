# Sign-in admits only invited people, decided by who they are, not when their account was made

The app is invite-only (#56, ADR 0003), but Supabase Auth makes an account
for anyone who asks: a Google sign-in for any Google account, and, while
sign-ups are on in the project, an email sign-in link for any address.
The auth callback used to refuse a newcomer only when the account had
been made in the same few seconds as the sign-in (`created_at` close to
`last_sign_in_at`). An email link opened later than that let an
uninvited address in with a fresh "My Budget" (found in the security
audit, #309).

Two rules replace that:

- The email sign-in form never makes an account
  (`signInWithOtp({ shouldCreateUser: false })`). An address without an
  account gets no link, and the form answers the same "check your email"
  either way, so it doesn't tell anyone which addresses are registered.
- The callback admits someone only when Supabase invited them
  (`invited_at`, set by `auth.admin.inviteUserByEmail`: ordinary invites,
  the first-owner bootstrap, and any later admin invite), an Invite is
  waiting for their email, or they already collaborate on a Budget
  (`isAllowedToSignIn`, `src/lib/signInGate.ts`). Anyone else is signed
  out; an account this sign-in just made is also deleted, and an older
  one is only refused, never deleted.

A future way in, such as the admin inviting someone to start their own
budget, plugs in by going through `inviteUserByEmail` (which sets
`invited_at`) or by adding a fact to `isAllowedToSignIn`.

## Considered options

- **Keep the timing check and add `shouldCreateUser: false`** — rejected:
  timing says nothing about who someone is, and accounts made before the
  change (or by Google) would still get in.
- **Admit anyone who owns a Budget** — rejected: an account that slipped
  in earlier owns the "My Budget" the app made for it.
- **Rely only on turning off sign-ups in Supabase** — kept as a separate
  settings choice: it's per project and easy to turn back on by mistake,
  so the app enforces the rule itself.
