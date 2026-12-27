# The app serves its own MCP server, behind Supabase OAuth

The Owner talks to his budget through Claude. Until now that went through a
separate MCP server on Render that calls YNAB's API, and for a short while
the budget app's REST API (ADR 0022). That is two hops and a second service
to run, with a client secret kept on Render. #282 plans an MCP server inside
the app itself; this ADR settles its design and the first, read-only cut.

## Decision

### One endpoint in the app, without sessions

The server lives at `/api/mcp` on the app's own origin, on Vercel, using the
Streamable HTTP transport of the official SDK
(`@modelcontextprotocol/sdk`, `WebStandardStreamableHTTPServerTransport`).

- **No MCP sessions.** Each request builds its own server and answers with
  plain JSON (`enableJsonResponse`), so the endpoint is an ordinary
  serverless function with nothing to keep between requests. The read
  tools need no server push.
- **Only POST.** GET and DELETE answer 405 with `Allow: POST`, before the
  bearer check. Without sessions the server never pushes, so the
  transport's GET stream would stay open and empty until the function
  timed out, and a client would keep reopening it, each time counting
  against the app's hourly allowance (ADR 0024). The Streamable HTTP spec
  has such a server answer 405, and clients then stop asking. (Changed
  after the write tools' first end-to-end run; it used to hand every
  method to the transport.)

### Sign-in: the REST API's tokens, found by discovery

The endpoint takes the same bearer tokens as the REST API and checks them
the same way, with `authenticateApiRequest` (ADR 0022): a Supabase token
issued to an API Client, for a User who isn't deactivated and who gave that
client an API Grant on the consent page. Connected apps lists and revokes
it like any other.

An MCP client finds where to sign in by itself (MCP authorization spec,
RFC 9728):

- A request without a valid token gets **401** with
  `WWW-Authenticate: Bearer resource_metadata="…", scope="openid email"`.
- `/.well-known/oauth-protected-resource/api/mcp` (and the bare
  well-known path) serves the **protected resource metadata**: the
  resource is the endpoint's URL on the origin the client reached, and the
  only authorization server is the project's Supabase Auth issuer
  (`<NEXT_PUBLIC_SUPABASE_URL>/auth/v1`), whose own discovery document
  the client reads next.
- Both paths are left out of the middleware, like `/api/v1/`, so a client
  with no browser session reaches them.

The token's audience is `authenticated`, not the MCP endpoint: Supabase
doesn't issue resource-bound tokens. A token for the REST API also opens
the MCP server and the other way round, which is fine because both are the
same app and the same API Grant.

### Clients are registered by hand, as public clients

(Dynamic client registration is now on, and the consent page allows only
known redirect URLs: see ADR 0033, which adds Grok.)

Dynamic client registration stays off (ADR 0022). Each MCP client is
registered in Supabase as a **public** OAuth app (no secret, PKCE only),
with its exact redirect URL:

- **Claude** (claude.ai, the desktop and mobile apps):
  `https://claude.ai/api/mcp/auth_callback`. The user enters the client ID
  in the custom connector's advanced settings.
- Claude Code signs in through a localhost callback on a random port,
  which a registered redirect URL can't match, so it isn't supported until
  Supabase allows that.

Register it in the production project, and in the dev project to try a
preview.

### Tools in the app's own words

The tools return the app's names and ids, not YNAB's: `ready_to_assign`,
`assigned`, `available`, `split_lines`, budgets rather than plans. They
load data with the REST API's loaders (`src/lib/api/planData.ts`) and the
Reflect report's (`src/lib/reflect.ts`), so the figures match the budget
page and the API. Money stays in integer milliunits; each amount also comes
formatted in the budget's currency as `…_display`.

Every tool takes an optional `budget_id`; without it, the User's default
budget. A budget the caller can't open answers "not found", the same as a
missing one.

The first cut is read-only: `list_budgets`, `get_budget_month`,
`list_accounts`, `list_categories`, `list_transactions` (newest first, 100
by default, at most 500, with `truncated` when older matches were left out),
`get_transaction`, `list_payees`, `list_scheduled_transactions` and
`get_spending_report`. Write tools follow the REST API's writes (#278) and
will check the API Grant's access level, as the API does.

## Consequences

- The Render server and the "YNAB MCP" OAuth app can be retired once this
  works end to end; that is the Owner's call.
- Claude Code can't connect yet (see above).
- The Supabase OAuth server is still in beta: the risk ADR 0022 names
  applies here too.
