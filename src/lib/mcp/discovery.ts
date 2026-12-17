/**
 * How an MCP client finds where to sign in (#282, ADR 0023): the
 * protected resource metadata of RFC 9728, and the 401 that points at it.
 * The authorization server is Supabase's OAuth 2.1 server, the same one
 * that issues the REST API's tokens (ADR 0022).
 */

/** The MCP endpoint's path on the app's origin. */
export const MCP_PATH = "/api/mcp";

/** Where the metadata document for the MCP endpoint is served (RFC 9728,
 * section 3.1: the well-known path, then the resource's path). */
export const RESOURCE_METADATA_PATH = `/.well-known/oauth-protected-resource${MCP_PATH}`;

/** Supabase's OAuth scopes. They say who the user is; what the app lets
 * a client do is its API Grant (ADR 0022). */
export const MCP_SCOPES = ["openid", "email"] as const;

/** The issuer of Supabase Auth for a project URL, e.g.
 * `https://<ref>.supabase.co` → `https://<ref>.supabase.co/auth/v1`. */
export function supabaseIssuer(supabaseUrl: string): string {
  return `${supabaseUrl.replace(/\/+$/, "")}/auth/v1`;
}

/** The app's public origin for a request, as the client reached it. */
export function requestOrigin(requestUrl: string): string {
  return new URL(requestUrl).origin;
}

/** The protected resource metadata for the MCP endpoint. `resource` must
 * equal the URL the user enters in their MCP client, and clients only use
 * the first authorization server. */
export function protectedResourceMetadata(origin: string, supabaseUrl: string) {
  return {
    resource: `${origin}${MCP_PATH}`,
    authorization_servers: [supabaseIssuer(supabaseUrl)],
    scopes_supported: [...MCP_SCOPES],
    bearer_methods_supported: ["header"],
    resource_name: "Budget App",
  };
}

/** The `WWW-Authenticate` value on the MCP endpoint's 401, which starts
 * the client's sign-in. */
export function mcpWwwAuthenticate(origin: string): string {
  return `Bearer resource_metadata="${origin}${RESOURCE_METADATA_PATH}", scope="${MCP_SCOPES.join(" ")}"`;
}
