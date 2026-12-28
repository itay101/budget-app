/**
 * The reasons /sign-in can show for sending someone back to it. The auth
 * callback puts one of these codes in `?error=`, and the page turns it
 * into a translated message. Anything else in `?error=` is ignored, so a
 * crafted link can't make the real sign-in page show text of its
 * author's choosing.
 */
export const SIGN_IN_ERRORS = {
  "invite-only": "inviteOnly",
  "link-expired": "linkExpired",
  blocked: "blocked",
} as const;

export type SignInErrorCode = keyof typeof SIGN_IN_ERRORS;

/** The translation key under `signIn.errors` for a known code, or undefined. */
export function signInErrorKey(
  code: string | undefined,
): (typeof SIGN_IN_ERRORS)[SignInErrorCode] | undefined {
  if (!code || !Object.hasOwn(SIGN_IN_ERRORS, code)) return undefined;
  return SIGN_IN_ERRORS[code as SignInErrorCode];
}
