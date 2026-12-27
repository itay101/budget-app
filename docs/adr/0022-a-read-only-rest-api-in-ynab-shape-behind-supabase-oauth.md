# A read-only REST API in YNAB's shape, behind Supabase OAuth

The app had no way in except its own pages: every mutation is a server
action and every read is a server component. YNAB has a public REST API that
other tools sign in to with OAuth, and the Owner already runs an MCP server
that reads and writes his YNAB data through it. Reaching YNAB parity means
the same tools can talk to this app (#240, Phase I). #278 is the plan; this
ADR settles its design and the first, read-only cut.

## Decision

### Supabase is the OAuth server

Supabase Auth's OAuth 2.1 server (in beta) issues the tokens: authorization
code with PKCE, refresh tokens, and access tokens that are ordinary Supabase
JWTs with an extra `client_id` claim. The app does not run its own token
endpoint or store any token.

- The authorize step sends the browser to the app's **consent page**,
  `/oauth/consent?authorization_id=…`, which must be set as the
  authorization path in each Supabase project.
- API Clients are registered by hand in the Supabase dashboard. Dynamic
  client registration stays off, so only a client the Owner registered can
  ask anyone to sign in. (Changed by ADR 0033: registration is on, and the
  consent page allows only clients with a known redirect URL.)
- The consent page goes through the normal sign-in (Continue with Google or
  a magic link), which keeps the invite-only rule (#86): someone without an
  account here can't consent to anything.

The beta is a risk: if Supabase changes the API, only the consent page and
the Connected apps page call it (`supabase.auth.oauth`).

### What the app lets an API Client do: the API Grant

Supabase's scopes are the OpenID ones (`openid email profile`) and say
nothing about budgets. So the consent page asks how much the app may do,
**Read only** or **Read and write**, and keeps the answer as an **API Grant**
(`ApiGrant`): one row per User and API Client, holding the client's id and
name and the access level.

- Approving approves the request in Supabase, then writes or replaces the
  grant, so a refused approval leaves any existing grant as it was.
  Denying writes nothing.
- When Supabase says the user already consented to this client, it skips
  straight to a redirect, and that answer doesn't name the client, so the
  app can't record a grant then. If no grant exists, the API answers 401,
  and **Connected apps** lists the client as "No access yet" with
  **Disconnect**, which revokes the Supabase consent so the next sign-in
  asks again.
- Every API request needs a grant for the token's user and client. Revoking
  one on the **Connected apps** page (`/connected-apps`) deletes the row
  and calls Supabase's `revokeGrant`, which ends the client's sessions and
  refresh tokens. Without the row, a token that hasn't expired yet still
  gets 401.
- A grant belongs to a User, not a Budget, so it is not audited under ADR
  0002: it changes no budget data.

The table ships with row level security on, like every public table.

### Where the API lives

The API is route handlers under `/api/v1/`, beside the server actions, not
instead of them. AGENTS.md said "server actions … rather than a separate API
layer"; it now says the pages keep using server actions and the public API
is the only route-handler layer for budget data.

- The handlers call the same helpers the pages do (`getBudgetMonthRows`,
  `getBudgetMonthRange`, `requireBudgetAccess` with an explicit user), so
  the figures can't drift from what the budget page shows.
- `middleware.ts` skips `/api/v1`, so a request without a browser session
  isn't redirected to `/sign-in`.

### Tokens open the API, cookies open the pages

- The API only reads `Authorization: Bearer <token>`. The token is verified
  with Supabase (`getClaims`), must carry a `client_id`, its user must exist
  and not be deactivated, and an API Grant must exist. A browser's session
  cookie never opens the API.
- A session whose access token carries a `client_id` never opens a page:
  `getCurrentUser` treats it as signed out. Otherwise an API Client holding
  a Read only token could put it in a cookie and call the server actions,
  which write.

### Endpoints follow YNAB's current API

YNAB renamed budgets to **plans**, and its current API and SDK (v5) use
`/plans/{plan_id}/…`. The API serves those paths, so a client built against
YNAB's API only changes its base URL. `/api/v1/budgets/…` is rewritten to
the same handlers for clients written against the older names, and there
the list and detail responses use the older keys (`budgets`,
`default_budget`, `budget`).

The read-only cut serves:

- `/user`
- `/plans` (with `include_accounts`), `/plans/{plan_id}`, `/plans/{plan_id}/settings`
- `/accounts`, `/accounts/{account_id}`
- `/categories`, `/categories/{category_id}`
- `/months`, `/months/{month}`, `/months/{month}/categories/{category_id}`
- `/payees`, `/payees/{payee_id}`
- `/transactions` (`since_date`, `type=uncategorized|unapproved`),
  `/transactions/{transaction_id}`, and the same list under
  `/accounts/{id}/`, `/categories/{id}/`, `/payees/{id}/` and `/months/{month}/`
- `/scheduled_transactions`, `/scheduled_transactions/{id}`

`plan_id` may be `last-used` or `default`; both mean the User's default
Budget (#189), else their oldest one, since the app doesn't track a last
used budget per client.

Responses use YNAB's field names and `{"data": …}` envelope, ISO dates,
amounts in milliunits (which is already how the app stores money), and
YNAB's error shape `{"error": {"id", "name", "detail"}}`. A budget the user
can't see, or any id inside it that doesn't exist, is `404.2
resource_not_found`, the same answer either way (as `requireBudgetAccess`
does).

Where the app and YNAB differ:

- **Delta requests.** `last_knowledge_of_server` is accepted and ignored:
  every response is the full list, and `server_knowledge` is the time of the
  request. Nothing is ever reported as `deleted: true`, since deleted rows
  are gone.
- **Transfers** have no payee row here (ADR 0007): `payee_id` is null,
  `payee_name` is "Transfer: <account>", and `transfer_payee_id` on an
  account is null.
- **Splits** (ADR 0016) are one transaction with `subtransactions`; the
  parent's `category_id` is null.
- **Categories** carry this month's `budgeted`, `activity` and `balance`
  (Available). Goal fields, notes and Age of Money are left out in this cut
  (they are optional in YNAB's schema). Inflow: Ready to Assign is listed
  under an internal group, with this month's income as `activity` and
  Ready to Assign as `balance`.
- **Months** are worked out one by one with the budget page's own code,
  over the budget's navigable range. That is fine for one household's
  budget and would be the first thing to cache if it gets slow.
- **Plan detail** is YNAB's full export: accounts, payees, category groups,
  categories (this month), months, transactions, subtransactions and
  scheduled transactions. Payee locations are always empty.

### Not in this cut

- Writes: transactions (including splits and approving imports) and a
  month's assigned amount, with a rate limit of 200 requests an hour per
  token, as YNAB has. Read and write grants are already recorded so
  existing clients don't need to consent again.
- The app acting as an MCP server, webhooks, and the client's name in the
  audit trail.

## Consequences

- The Owner has to turn on the OAuth Server in both Supabase projects, set
  the authorization path to `/oauth/consent`, and register his MCP client
  (its redirect URL) before any token can be issued. Until then the API
  answers 401 and the consent page says the request is invalid.
- Every new endpoint must resolve its Budget with `requireBudgetAccess(id,
  user)` and its rows through that Budget, as the pages do.
- A future write endpoint must check the grant's access level, not just
  that a grant exists.
