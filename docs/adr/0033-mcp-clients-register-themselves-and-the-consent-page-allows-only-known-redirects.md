# MCP clients register themselves, and the consent page allows only known redirects

The Owner wants Grok, as well as Claude, to use the app's MCP server
(ADR 0023). ADR 0022 and ADR 0023 kept Supabase's dynamic client
registration off and registered each client by hand, with the user
entering its client ID in the MCP client's settings. Grok's custom
connectors on grok.com have no place to enter a client ID: they register
themselves with the authorization server (dynamic client registration),
then sign in with PKCE. With registration off, Grok can't connect at all.

## Decision

- **Dynamic client registration is on** in the Supabase projects
  (Authentication > OAuth Server > Allow Dynamic OAuth Apps). Any app can
  now register a client and send a User to the consent page.
- **The consent page only lets a User approve a client whose registered
  redirect URL is on the app's list** (`src/lib/oauthClients.ts`). The
  redirect URL is where the sign-in code goes back to; a look-alike app can
  copy Claude's or Grok's name, but a code sent to their redirect URL is
  of no use to it. Any other client gets a page that says it can't connect,
  with no Allow button, so it never gets an API Grant, and without a grant
  the REST API and the MCP server answer 401 (ADR 0022).
- The list starts with:
  - Claude: `https://claude.ai/api/mcp/auth_callback` (still registered by
    hand; it keeps working as before).
  - Grok: `https://grok.com/connectors-oauth-exchange-code/`. xAI's docs
    don't publish this URL; it is the callback that other MCP servers saw
    Grok register with. If Grok sends another one, the consent page refuses
    it and the list needs that URL.
  - Grok Bot (the agent in the Grok app): `https://www.cursor.com/agents/mcp/oauth/callback`.
    Grok Bot runs on Cursor's agent service, so it registers itself as
    "Cursor" with Cursor's callback (and a localhost callback, which stays
    off the list). Added Jan 2, 2027, after its first sign-in was refused;
    the consent page names it "Cursor".
- A trailing slash doesn't matter when comparing; the scheme (https), host
  and path must match exactly.

A new client means adding its redirect URL to the list in a PR; nothing
changes in Supabase.

## Consequences

- This replaces "Dynamic client registration stays off" in ADR 0022 and
  ADR 0023.
- Self-registered clients pile up in Supabase's OAuth apps list, a new one
  each time Grok connects. They can't do anything without a grant; the
  Owner can delete unused ones there.
- Invite-only sign-in still holds: the consent page goes through the normal
  sign-in first (ADR 0022).
- A client registered by hand whose redirect URL isn't on the list, such as
  the old "YNAB MCP" app (#282), can no longer be approved. Its existing
  grants still work until revoked on Connected apps.
- The xAI API's remote MCP tool only sends a fixed bearer token, and the
  app's tokens expire within the hour, so the xAI API isn't supported.
