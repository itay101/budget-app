/**
 * Who may sign in (ADR 0003, #56: the app is invite-only). Supabase Auth
 * will make an account for any email or Google account that asks, so the
 * app decides at the auth callback, once it knows who signed in.
 *
 * Someone may enter when any of these holds:
 * - Supabase invited them (`invited_at` is set): every ordinary invite,
 *   the first-owner bootstrap, and every App Invite (ADR 0025, including
 *   its one-time link, which only works for an email Supabase invited) go
 *   through `auth.admin.inviteUserByEmail`, which sets it;
 * - an Invite to a Budget is waiting for their email;
 * - they already collaborate on a Budget.
 *
 * Nothing else lets someone in: not the timing of the account's creation,
 * and not a Budget they own (an account that slipped in earlier would own
 * the "My Budget" the app made for it).
 */
export type SignInFacts = {
  /** The Supabase user's `invited_at`, when Supabase invited them. */
  invitedAt: string | null | undefined;
  /** Whether an Invite is waiting for their email. */
  hasPendingInvite: boolean;
  /** Whether they collaborate on any Budget. */
  hasMembership: boolean;
};

export function isAllowedToSignIn(facts: SignInFacts): boolean {
  return Boolean(facts.invitedAt) || facts.hasPendingInvite || facts.hasMembership;
}

/**
 * Whether Supabase refused to send a sign-in link because the email has
 * no account and the request asked it not to make one
 * (`shouldCreateUser: false`). The sign-in form answers this the same way
 * as a sent link, so it never tells anyone which emails have accounts.
 */
export function isUnknownEmailRefusal(error: { code?: string; message: string }): boolean {
  return error.code === "otp_disabled" || /signups? not allowed/i.test(error.message);
}
