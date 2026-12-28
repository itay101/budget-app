import { NextResponse } from "next/server";
import type { User } from "@prisma/client";
import type { User as SupabaseUser } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { prisma } from "@/lib/prisma";
import { acceptPendingInvites } from "@/lib/invites";
import { markAppInviteUsed } from "@/lib/appInvites";
import { safeRedirectPath } from "@/lib/safeRedirect";
import { isAllowedToSignIn } from "@/lib/signInGate";
import { isLocale, LOCALE_COOKIE, LOCALE_COOKIE_OPTIONS } from "@/lib/locale";
import type { SignInErrorCode } from "@/lib/signInErrors";

// Always run this on request — it exchanges a one-time code for a
// session, never something to prerender or cache.
export const dynamic = "force-dynamic";

// How close `created_at`/`last_sign_in_at` must be to count as "this
// auth.users row was just created by this very request" — see the
// invite-only gate below. A few seconds of slack for clock/transaction
// rounding, nowhere near long enough to misfire on a real returning user.
const JUST_CREATED_SLACK_MS = 5_000;

/**
 * Copies the User's saved language into the locale cookie (#199, ADR
 * 0018), so a language picked on another device follows them here. With
 * no saved language the cookie is cleared, so a language left behind by
 * someone else on a shared browser doesn't carry over: the page follows
 * the browser instead.
 */
function withSavedLocale(response: NextResponse, user: User | null): NextResponse {
  if (isLocale(user?.locale)) {
    response.cookies.set(LOCALE_COOKIE, user.locale, LOCALE_COOKIE_OPTIONS);
  } else {
    response.cookies.delete(LOCALE_COOKIE);
  }
  return response;
}

/** Whether this sign-in just made the account: its first sign-in ever. */
function isJustCreated(user: SupabaseUser): boolean {
  const createdAt = new Date(user.created_at).getTime();
  const lastSignInAt = user.last_sign_in_at ? new Date(user.last_sign_in_at).getTime() : createdAt;
  return Math.abs(lastSignInAt - createdAt) < JUST_CREATED_SLACK_MS;
}

/**
 * The invite-only gate (ADR 0025): null when this user may enter, else the
 * redirect back to /sign-in, after signing them out (and deleting the
 * account when this sign-in just made it).
 */
async function refuseUninvited(
  supabase: Awaited<ReturnType<typeof createClient>>,
  user: SupabaseUser,
  origin: string,
): Promise<NextResponse | null> {
  const email = user.email?.toLowerCase();
  const [invite, membership] = await Promise.all([
    email ? prisma.invite.findFirst({ where: { email }, select: { id: true } }) : null,
    prisma.budgetMembership.findFirst({ where: { userId: user.id }, select: { id: true } }),
  ]);
  const allowed = isAllowedToSignIn({
    invitedAt: user.invited_at,
    hasPendingInvite: invite !== null,
    hasMembership: membership !== null,
  });
  if (allowed) return null;

  if (isJustCreated(user)) {
    await createAdminClient().auth.admin.deleteUser(user.id);
  }
  await supabase.auth.signOut().catch(() => {});
  const signInUrl = new URL("/sign-in", origin);
  signInUrl.searchParams.set("error", "invite-only" satisfies SignInErrorCode);
  return NextResponse.redirect(signInUrl);
}

/**
 * The rest of a sign-in that passed the invite-only gate: a blocked User
 * (#360, ADR 0035) is signed straight back out (Supabase's ban usually
 * refuses the sign-in before this; this covers a link or code issued
 * before the block). Anyone else has their waiting Invites accepted and
 * goes on to `destination`.
 */
async function finishSignIn(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  destination: string,
  origin: string,
): Promise<NextResponse> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (user?.blockedAt) {
    await supabase.auth.signOut().catch(() => {});
    const signInUrl = new URL("/sign-in", origin);
    signInUrl.searchParams.set("error", "blocked" satisfies SignInErrorCode);
    return NextResponse.redirect(signInUrl);
  }
  if (user) {
    await acceptPendingInvites(user);
    await markAppInviteUsed(user);
  }
  return withSavedLocale(NextResponse.redirect(destination), user);
}

/**
 * Where Supabase's magic-link email *and* the "Continue with Google"
 * button (src/app/sign-in/actions.ts's signInWithGoogle) both point.
 * Exchanges the `code` query param for a real session (setting the
 * session cookie via the server client), then sends the user on to
 * wherever they were headed — middleware.ts stashed that as `?next=`
 * when it first redirected them to /sign-in.
 *
 * This is also the "on sign-in" moment #73/ADR 0003 means for accepting
 * a pending Invite: right after a session exists, before the redirect,
 * any Invite addressed to this email is converted into a
 * BudgetMembership (see acceptPendingInvites's doc comment for why this
 * lives here rather than in getCurrentUser).
 *
 * Invite-only gate (#86, ADR 0025): Supabase makes an account for any
 * Google account, and for any email whose sign-in link was asked for
 * before sendSignInLink stopped that, so the callback decides who may
 * enter, by isAllowedToSignIn (src/lib/signInGate.ts): invited by
 * Supabase, a waiting Invite, or an existing collaboration. Anyone else
 * is signed out and sent back to /sign-in. An account this very sign-in
 * just made (`created_at` ~= `last_sign_in_at`) is deleted too, so a
 * stranger's Google sign-in leaves nothing behind; an older account is
 * never deleted here, only refused.
 */
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const next = safeRedirectPath(searchParams.get("next"));

  if (code) {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error && data.user) {
      const refused = await refuseUninvited(supabase, data.user, origin);
      if (refused) return refused;

      return finishSignIn(supabase, data.user.id, `${origin}${next}`, origin);
    }
  }

  const signInUrl = new URL("/sign-in", origin);
  signInUrl.searchParams.set("error", "link-expired" satisfies SignInErrorCode);
  return NextResponse.redirect(signInUrl);
}
