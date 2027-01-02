import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import {
  browserErrorMessage,
  readUserError,
  type InlineActionError,
  type UserErrorKey,
} from "@/lib/userErrorInfo";

/**
 * Turns what a failed action threw, or the `{ key, values }` it returned,
 * into text in the reader's language (#199). A UserError
 * (src/lib/userError.ts) is read from its digest, the only part a
 * production build sends the browser. Any other server error reaches the
 * browser with React's "message omitted" text, so it reads as the generic
 * message; an error thrown in the browser keeps its own.
 */
export function useFormatError(): (err: unknown) => string {
  const t = useTranslations("errors");
  return (err) => {
    const userError = readUserError(err);
    const key = userError?.key as UserErrorKey | undefined;
    if (key && t.has(key)) return t(key, userError?.values);
    return browserErrorMessage(err) ?? t("generic");
  };
}

/**
 * The text for an error an action returned inline (`{ error }`): a
 * UserError's key and values, translated, or a third-party (Supabase)
 * message, which only comes in English and is shown as is.
 */
export function inlineErrorText(
  error: InlineActionError,
  formatError: (err: unknown) => string,
): string {
  return typeof error === "string" ? error : formatError(error);
}

/**
 * Wraps the "build a FormData from a handful of fields, call a Server
 * Action inside startTransition" pattern reimplemented at ~26 call sites
 * across TransactionsTable/BudgetSwitcherPopover/SidebarAccountRow/
 * CategoryGroupSection/HiddenCategoriesSection/ReconcileButton (#95).
 *
 * `run` sets exactly the given `fields` on a fresh FormData via
 * `formData.set` - it never sets a key for an `undefined`/omitted field,
 * so existing action signatures relying on `formData.get()`/`.has()` for
 * partial-update semantics keep working unchanged. Array fields (e.g.
 * `transactionIds`) must be JSON.stringify'd by the caller before being
 * handed to `run` - this hook only sets string values, it doesn't
 * serialize anything itself.
 *
 * The action runs inside this hook's own `useTransition`, so `pending`
 * reflects it - but `run` itself is a real async function whose returned
 * promise resolves/rejects with the actual `action(formData)` outcome
 * (not merely when the transition settles), so callers can `await run(...)`
 * and branch on the result or a thrown error. On success `error` is
 * cleared; on failure it's set to a formatted message and the error is
 * rethrown, so a caller that needs to react to failure (e.g. not update
 * local state) can still catch it around its own `run(...)` call.
 */
export function useServerAction<T>(
  action: (formData: FormData) => Promise<T>,
): {
  run: (fields: Record<string, string | undefined>) => Promise<T | undefined>;
  pending: boolean;
  error: string | null;
} {
  // React 18's startTransition doesn't track an async callback past its
  // first `await` - the transition (and its `isPending`) is done as soon as
  // the callback synchronously returns, well before `action` resolves. So
  // `pending` here is our own in-flight counter, not useTransition's.
  const [, startTransition] = useTransition();
  const [pendingCount, setPendingCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const formatError = useFormatError();

  function run(fields: Record<string, string | undefined>): Promise<T | undefined> {
    const formData = new FormData();
    for (const [key, value] of Object.entries(fields)) {
      if (value === undefined) continue;
      formData.set(key, value);
    }

    setPendingCount((count) => count + 1);
    return new Promise<T | undefined>((resolve, reject) => {
      startTransition(async () => {
        try {
          const result = await action(formData);
          setError(null);
          resolve(result);
        } catch (err) {
          setError(formatError(err));
          reject(err);
        } finally {
          setPendingCount((count) => count - 1);
        }
      });
    });
  }

  return { run, pending: pendingCount > 0, error };
}
