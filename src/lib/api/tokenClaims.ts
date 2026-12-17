/**
 * Reading the claims of a Supabase access token (#278, ADR 0022).
 *
 * Tokens that Supabase's OAuth server issues to an API Client carry a
 * `client_id` claim; a browser sign-in's tokens don't. That one claim is
 * what keeps the two apart: only a token with it opens the API, and a
 * session holding one never opens a page.
 */

/** The JSON payload of a JWT, without checking its signature. Only for a
 * token that was already verified, or to decide whether to refuse one. */
export function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const json = Buffer.from(parts[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
    const payload: unknown = JSON.parse(json);
    return payload && typeof payload === "object" && !Array.isArray(payload)
      ? (payload as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** The API Client a token was issued to, or null for a browser sign-in. */
export function apiClientIdOf(claims: Record<string, unknown> | null | undefined): string | null {
  const clientId = claims?.client_id;
  return typeof clientId === "string" && clientId.trim() !== "" ? clientId : null;
}

/** Whether a token belongs to an API Client rather than a browser sign-in. */
export function isApiClientToken(token: string | null | undefined): boolean {
  return !!token && apiClientIdOf(decodeJwtPayload(token)) !== null;
}
