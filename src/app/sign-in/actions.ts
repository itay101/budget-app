"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { safeRedirectPath } from "@/lib/safeRedirect";
import type { InlineActionError } from "@/lib/userErrorInfo";
import { isUnknownEmailRefusal } from "@/lib/signInGate";

/** Where Supabase sends the browser back to after sign-in: the app's auth
 * callback, carrying `next` once it's checked to stay on this site. */
async function callbackUrlFor(next: string): Promise<URL> {
  const origin = (await headers()).get("origin");
  const callbackUrl = new URL("/auth/callback", origin ?? undefined);
  if (next) {
    callbackUrl.searchParams.set("next", safeRedirectPath(next));
  }
  return callbackUrl;
}

/**
 * Sends a magic-link sign-in email. There's no signup form anywhere in
 * this app — signup is invite-only (see #56) — so this same action
 * covers both a brand-new invitee's first sign-in and an existing user's
 * ordinary one; `signInWithOtp` doesn't distinguish the two; Supabase
 * simply emails a link either way. Converting a pending Invite into a
 * BudgetMembership on that first sign-in is #73's job, not this one.
 * It never makes an account (`shouldCreateUser: false`, ADR 0025): an
 * email without one gets no link, and the same "check your email" answer.
 */
export async function sendSignInLink(
  formData: FormData,
): Promise<{ error?: InlineActionError; sent?: boolean }> {
  const email = String(formData.get("email") ?? "")
    .trim()
    .toLowerCase();
  const next = String(formData.get("next") ?? "");

  if (!email) {
    return { error: { key: "emailRequired" } };
  }

  const supabase = await createClient();
  const callbackUrl = await callbackUrlFor(next);

  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      emailRedirectTo: callbackUrl.toString(),
      // Invite-only (ADR 0025): never make an account here. Invited
      // people already have one (auth.admin.inviteUserByEmail made it).
      shouldCreateUser: false,
    },
  });

  // An email with no account gets the same answer as one that has an
  // account, so the form never tells anyone which emails are registered.
  if (error && !isUnknownEmailRefusal(error)) {
    return { error: error.message };
  }

  return { sent: true };
}

/**
 * Starts a Google sign-in (#86): redirects the browser to Google's
 * consent screen, which itself redirects back to /auth/callback with a
 * `code` — the exact same code-exchange path the magic-link email uses,
 * just reached a different way. Unlike `sendSignInLink` above, this
 * doesn't itself decide who's allowed in: signInWithOAuth will happily
 * create a brand-new Supabase account for any Google account, invited or
 * not, so the invite-only check has to happen after the fact, in the
 * callback route once we actually know who signed in — see its doc
 * comment.
 *
 * Only returns (with an error) if Supabase couldn't even start the OAuth
 * flow (e.g. the Google provider isn't configured); on success this
 * redirects and never returns, same as any other Server Action `redirect`.
 */
export async function signInWithGoogle(
  formData: FormData,
): Promise<{ error?: InlineActionError }> {
  const next = String(formData.get("next") ?? "");

  const supabase = await createClient();
  const callbackUrl = await callbackUrlFor(next);

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: callbackUrl.toString(),
    },
  });

  if (error || !data.url) {
    return { error: error?.message ?? { key: "googleSignInFailed" } };
  }

  redirect(data.url);
}
