/**
 * Which API Clients may connect (ADR 0033). Supabase's dynamic client
 * registration lets any app register itself, so the consent page only
 * lets a User approve a client whose redirect URL is one of these: the
 * place its sign-in code goes back to. A look-alike app can copy a name,
 * but not a redirect URL it doesn't control.
 */

/** The callbacks of the MCP clients the Owner uses. */
export const ALLOWED_REDIRECT_URIS: readonly string[] = [
  // Claude (claude.ai, the desktop and mobile apps), registered by hand.
  "https://claude.ai/api/mcp/auth_callback",
  // Grok's custom connectors on grok.com, which register themselves.
  "https://grok.com/connectors-oauth-exchange-code/",
  // Grok Bot (the Grok app's agent), which runs on Cursor's agent service:
  // it registers itself as "Cursor" with Cursor's callback (seen Jan 2,
  // 2027). Its localhost callback stays off the list.
  "https://www.cursor.com/agents/mcp/oauth/callback",
];

/** An https URL's origin and path without a trailing slash, the form both
 * sides are compared in; null for anything else. */
function comparableUri(uri: string): string | null {
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
}

const allowed = new Set(ALLOWED_REDIRECT_URIS.map((uri) => comparableUri(uri)));

/** Whether a client's registered redirect URL is one the app lets connect.
 * A trailing slash doesn't matter; the host, path and https do. */
export function isAllowedRedirectUri(uri: string | null | undefined): boolean {
  const comparable = uri ? comparableUri(uri) : null;
  return comparable !== null && allowed.has(comparable);
}
