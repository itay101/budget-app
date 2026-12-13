/**
 * The error a server action throws when it refuses something the person
 * did, like a missing name (#199). Its message is the English text, for
 * logs, tests and `next dev`; its digest carries the message key, which is
 * all a production build sends the browser, so useServerAction can show
 * the refusal in the reader's language. Errors that only a bug can cause
 * (a missing id, a malformed field) stay plain Errors: the person sees
 * the generic "Something went wrong" for those.
 */
import en from "@/i18n/messages/en.json";
import { userErrorDigest, type UserErrorInfo, type UserErrorKey, type UserErrorValues } from "./userErrorInfo";

/** The English text of an "errors" message. Those messages use only plain
 * `{name}` arguments (messages.test.ts checks), so this needs no ICU. */
function englishErrorMessage(key: UserErrorKey, values: UserErrorValues = {}): string {
  return en.errors[key].replace(/\{(\w+)\}/g, (match, name: string) =>
    name in values ? String(values[name]) : match,
  );
}

export class UserError extends Error {
  readonly key: UserErrorKey;
  readonly values: UserErrorValues | undefined;
  readonly digest: string;

  constructor(key: UserErrorKey, values?: UserErrorValues) {
    super(englishErrorMessage(key, values));
    this.name = "UserError";
    this.key = key;
    this.values = values;
    this.digest = userErrorDigest({ key, values });
  }

  /** The error for a validator's answer (see UserErrorInfo). */
  static from({ key, values }: UserErrorInfo): UserError {
    return new UserError(key, values);
  }
}
