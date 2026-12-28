import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { prisma } from "@/lib/prisma";
import { E2E_TEST_USER_COOKIE, isE2ETestAuthEnabled } from "@/lib/e2eTestAuth";
import { isApiClientToken } from "@/lib/api/tokenClaims";
import type { User } from "@prisma/client";
import type { SignInErrorCode } from "@/lib/signInErrors";

/**
 * The signed-in user, for Server Components/Actions to authorize
 * against. middleware.ts already redirects a signed-out request to
 * /sign-in before it reaches here, so the `redirect` below is a
 * defensive backstop (e.g. a session that expired between the
 * middleware check and this call), not the primary gate.
 *
 * The public."User" row is expected to already exist by the time this
 * runs — the mirror trigger (prisma/migrations/20260913120000_add_auth_and_sharing)
 * inserts it the moment the Supabase auth user is created, before any
 * sign-in is even possible.
 *
 * This is the single chokepoint #71 builds "does this user own/
 * collaborate on this Budget" authorization on top of.
 */
export async function getCurrentUser(): Promise<User> {
  // The e2e test-only login shortcut (#72, docs/adr/0006) — see
  // e2e/global-setup.ts and src/app/api/e2e-test-login/route.ts. Both
  // conditions in isE2ETestAuthEnabled() must hold for this branch to
  // ever run; everywhere else (including every Vercel deployment) this
  // is always false and the real Supabase flow below is the only path.
  if (isE2ETestAuthEnabled()) {
    const testUserId = (await cookies()).get(E2E_TEST_USER_COOKIE)?.value;
    if (testUserId) {
      const testUser = await prisma.user.findUnique({
        where: { id: testUserId },
      });
      if (testUser) {
        return refuseBlocked(testUser);
      }
    }
  }

  const supabase = await createClient();
  const {
    data: { user: supabaseUser },
  } = await supabase.auth.getUser();

  if (!supabaseUser) {
    redirect("/sign-in");
  }

  // A token Supabase's OAuth server issued to an API Client never opens a
  // page (#278, ADR 0022), even if someone puts it in the session cookie:
  // the pages' server actions write, and a Read only API Grant mustn't.
  // getUser() above already verified this same token with Supabase.
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (isApiClientToken(session?.access_token)) {
    redirect("/sign-in");
  }

  const user = await prisma.user.findUnique({ where: { id: supabaseUser.id } });
  if (!user) {
    throw new Error(
      `No public.User row for authenticated Supabase user ${supabaseUser.id} — the auth.users mirror trigger should have created one`,
    );
  }

  return refuseBlocked(user);
}

/**
 * A blocked User (#360, ADR 0035) gets no page and no server action: the
 * session they had is signed out everywhere (its refresh tokens revoked;
 * Supabase's ban already stops new ones) and they land on /sign-in with
 * the reason. /sign-in never calls this, so there's no redirect loop.
 */
async function refuseBlocked(user: User): Promise<User> {
  if (!user.blockedAt) return user;
  const supabase = await createClient();
  await supabase.auth.signOut().catch(() => {});
  redirect(`/sign-in?error=${"blocked" satisfies SignInErrorCode}`);
}
