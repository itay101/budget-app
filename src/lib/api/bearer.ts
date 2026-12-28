import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { ApiGrant, User } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { apiClientIdOf } from "@/lib/api/tokenClaims";
import { unauthorized } from "@/lib/api/errors";
import { countApiRequest } from "@/lib/api/rateLimit";

let verifier: SupabaseClient | null = null;

/** A Supabase client that only verifies tokens: no session, no cookies. */
function tokenVerifier(): SupabaseClient {
  verifier ??= createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } },
  );
  return verifier;
}

/** The token after `Bearer `, or null when the header is missing or isn't
 * a bearer token. */
export function bearerToken(authorization: string | null): string | null {
  const match = authorization?.match(/^Bearer\s+(\S+)\s*$/i);
  return match ? match[1] : null;
}

export type ApiCaller = { user: User; grant: ApiGrant };

/**
 * Who is calling the REST API (#278, ADR 0022). Only a bearer token opens
 * the API, never a session cookie. The token must:
 *
 * - verify with Supabase (signature and expiry),
 * - have been issued by its OAuth server to an API Client (`client_id`),
 * - belong to a User who exists and isn't deactivated,
 * - be covered by an API Grant for that User and client, which the User
 *   gave on the consent page and can revoke on Connected apps.
 *
 * Anything else is 401, with no hint of which check failed. A caller who
 * passes is then counted against their grant's hourly allowance, which
 * answers 429 once it's used up (src/lib/api/rateLimit.ts).
 */
export async function authenticateApiRequest(request: Request): Promise<ApiCaller> {
  const token = bearerToken(request.headers.get("authorization"));
  if (!token) throw unauthorized();

  const { data, error } = await tokenVerifier().auth.getClaims(token);
  const claims = error ? null : data?.claims;
  const clientId = apiClientIdOf(claims);
  const userId = typeof claims?.sub === "string" ? claims.sub : null;
  if (!clientId || !userId || claims?.role !== "authenticated") throw unauthorized();

  const grant = await prisma.apiGrant.findUnique({
    where: { userId_clientId: { userId, clientId } },
    include: { user: true },
  });
  // A blocked User's grants stop at once (#360, ADR 0035), as a removed one's do.
  if (!grant || grant.user.deactivatedAt || grant.user.blockedAt) throw unauthorized();

  await countApiRequest(grant.id);

  const { user, ...grantRow } = grant;
  return { user, grant: grantRow };
}
