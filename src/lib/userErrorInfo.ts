/**
 * A refusal a person can read, by its message key (#199). The text lives
 * under "errors" in src/i18n/messages/*.json, so the browser shows it in
 * the reader's language. This file holds no text itself, so client code
 * (the split editor, useServerAction) can import it without pulling the
 * English messages into the bundle; UserError (./userError) is the thrown
 * form, for server code.
 */
type ErrorMessages = (typeof import("@/i18n/messages/en.json"))["errors"];

export type UserErrorKey = keyof ErrorMessages;

export type UserErrorValues = Record<string, string | number>;

export type UserErrorInfo = { key: UserErrorKey; values?: UserErrorValues };

/** What an action that reports failure inline returns as its `error`: a
 * refusal by key, or a third-party service's own message as is. */
export type InlineActionError = UserErrorInfo | string;

/**
 * A production build sends the browser only a thrown error's `digest`,
 * never its message (React omits it so server details can't leak). A
 * UserError's digest is this prefix and its key and values as JSON, the
 * same way Next.js marks its own errors (`NEXT_REDIRECT;…`).
 */
const DIGEST_PREFIX = "USER_ERROR:";

export function userErrorDigest({ key, values }: UserErrorInfo): string {
  return DIGEST_PREFIX + JSON.stringify(values ? { key, values } : { key });
}

function isValues(value: unknown): value is UserErrorValues {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every((v) => typeof v === "string" || typeof v === "number")
  );
}

/** A key and values as an action sends them, its key not yet checked
 * against the messages: the caller's translator does that. */
export type UnverifiedUserErrorInfo = { key: string; values?: UserErrorValues };

/** True for a `{ key, values? }` an action returned or a digest held. */
function isUserErrorInfo(value: unknown): value is UnverifiedUserErrorInfo {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const { key, values } = value as { key?: unknown; values?: unknown };
  return typeof key === "string" && (values === undefined || isValues(values));
}

/**
 * The key and values a thrown UserError carries, read back from its
 * digest on either side of the network, or null for any other error.
 */
function userErrorFromDigest(err: unknown): UnverifiedUserErrorInfo | null {
  if (typeof err !== "object" || err === null || !("digest" in err)) return null;
  const { digest } = err;
  if (typeof digest !== "string" || !digest.startsWith(DIGEST_PREFIX)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(digest.slice(DIGEST_PREFIX.length));
  } catch {
    return null;
  }
  return isUserErrorInfo(parsed) ? parsed : null;
}

/** What an action returned or threw, read as a UserError's key and values. */
export function readUserError(err: unknown): UnverifiedUserErrorInfo | null {
  return isUserErrorInfo(err) ? err : userErrorFromDigest(err);
}

/**
 * The message of an error thrown in the browser itself, or null for one
 * that came from the server (it carries a digest, and in a production
 * build its message is React's "omitted" text, not ours).
 */
export function browserErrorMessage(err: unknown): string | null {
  if (!(err instanceof Error) || "digest" in err) return null;
  return err.message || null;
}
