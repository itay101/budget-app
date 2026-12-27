/**
 * The consent page's dealings with Supabase's OAuth server (#278, ADR
 * 0022): reading an authorization request, and answering it. The server is
 * in beta, so this and the Connected apps page are the only places that
 * call it. The page and its actions stay thin so these rules are unit
 * tested.
 */
import type { ApiAccess } from "@prisma/client";
import { createClient } from "@/lib/supabase/server";
import { saveApiGrant } from "@/lib/apiGrants";
import { isAllowedRedirectUri } from "@/lib/oauthClients";

export type AuthorizationRequest =
  | {
      kind: "consent";
      authorizationId: string;
      client: { id: string; name: string; uri: string };
      /** Where the client's sign-in code goes back to. */
      redirectUri: string;
      userId: string;
    }
  /** A client whose redirect URL isn't one the app lets connect
   * (src/lib/oauthClients.ts): the page says so and offers no Allow. */
  | { kind: "notAllowed"; clientName: string }
  /** The User already consented to this client: Supabase skips the page. */
  | { kind: "redirect"; url: string }
  /** Unknown, expired or already used. */
  | { kind: "invalid" };

export async function loadAuthorizationRequest(authorizationId: string): Promise<AuthorizationRequest> {
  if (!authorizationId) return { kind: "invalid" };
  const supabase = await createClient();
  const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(authorizationId);
  if (error || !data) return { kind: "invalid" };
  if ("authorization_id" in data) {
    return {
      kind: "consent",
      authorizationId: data.authorization_id,
      client: { id: data.client.id, name: data.client.name, uri: data.client.uri },
      redirectUri: data.redirect_uri,
      userId: data.user.id,
    };
  }
  return data.redirect_url ? { kind: "redirect", url: data.redirect_url } : { kind: "invalid" };
}

/** The first value of a page's search param. */
export function firstSearchParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

/** What the consent page shows: the request when it's this User's to
 * answer, a redirect when Supabase already has their consent, or the
 * invalid message. A request for another User is invalid here too, and a
 * client the app doesn't let connect gets the not-allowed message, since
 * dynamic registration lets any app ask (ADR 0033). */
export async function consentPageRequest(
  userId: string,
  authorizationId: string,
): Promise<AuthorizationRequest> {
  const request = await loadAuthorizationRequest(authorizationId);
  if (request.kind !== "consent") return request;
  if (request.userId !== userId) return { kind: "invalid" };
  if (!isAllowedRedirectUri(request.redirectUri)) return { kind: "notAllowed", clientName: request.client.name };
  return request;
}

/** Where a failed answer sends the browser: back to the page, which says
 * it didn't go through. */
export function consentRetryUrl(authorizationId: string): string {
  if (!authorizationId) return "/oauth/consent";
  return `/oauth/consent?authorization_id=${encodeURIComponent(authorizationId)}&error=1`;
}

/**
 * Allow: approves the request in Supabase, then records the API Grant
 * with the access level the User picked. The grant is written only once
 * Supabase has taken the approval, so a refused approval can't change the
 * access an existing grant gives. The request is read again rather than
 * trusted from the form, so the client and user can't be swapped, and a
 * client the app doesn't let connect is never approved. Returns
 * the API Client's redirect URL (with its code), or null when nothing was
 * approved.
 */
export async function approveAuthorizationRequest(
  userId: string,
  authorizationId: string,
  access: ApiAccess | null,
): Promise<string | null> {
  if (!access) return null;
  const request = await consentPageRequest(userId, authorizationId);
  if (request.kind !== "consent") return null;

  const supabase = await createClient();
  const { data, error } = await supabase.auth.oauth.approveAuthorization(authorizationId, {
    skipBrowserRedirect: true,
  });
  if (error || !data?.redirect_url) return null;
  await saveApiGrant(userId, request.client, access);
  return data.redirect_url;
}

/** Deny: records nothing and tells the API Client no. Returns its redirect
 * URL, or null when Supabase didn't take the answer. */
export async function denyAuthorizationRequest(authorizationId: string): Promise<string | null> {
  if (!authorizationId) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.auth.oauth.denyAuthorization(authorizationId, {
    skipBrowserRedirect: true,
  });
  return error ? null : (data?.redirect_url ?? null);
}
