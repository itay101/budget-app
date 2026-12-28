# Blocking a user marks the account and bans it in Supabase Auth

The Manage page (#358, ADR 0034) lets the App Admin block a user: they
can't get in until unblocked, and nothing is lost (the owner's pick,
Dec 28: "block, unblock and remove"). A sign-in can come by email link,
Google, a session already open, or an API/MCP grant, so one mark alone
would miss some of them.

## Decision

- **Two marks.** `User.blockedAt` in the app's database, and a Supabase
  Auth ban (`ban_duration` of about a hundred years). The ban stops a new
  sign-in and the refresh of an open session; the database mark is what
  the app checks on each request.
- **Where the app checks it:** `getCurrentUser` (every page and server
  action) signs a blocked User out everywhere and sends them to /sign-in
  with a "blocked" reason; the auth callback does the same right after a
  sign-in, for a link issued before the block; an API/MCP grant of a
  blocked User answers 401, as a removed one's does.
- **Order:** Block writes the database mark first, so the next request is
  refused even if the Supabase call then fails. Unblock lifts the ban
  first, so a failure leaves the person blocked rather than half let in.
- **Limits:** the App Admin can't block their own account from the page,
  and a removed account can't be blocked or unblocked. Block asks for a
  second press that names the email; Unblock doesn't, since it only gives
  back what blocking took.
- Blocking isn't Budget data, so it writes no AuditEntry. Budgets the
  person owns or shares are untouched; their Collaborators keep working.

## Considered options

- **Only the Supabase ban** — rejected: an access token already issued
  keeps working until it expires, and API grants would not notice.
- **Only the database mark** — rejected: Supabase would still issue new
  sessions, and the app would have to refuse each one itself.
