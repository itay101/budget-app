"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { sendSignInLink, signInWithGoogle } from "@/app/sign-in/actions";
import { inlineErrorText, useFormatError } from "@/components/useServerAction";

export function SignInForm({ next, defaultEmail }: { next?: string; defaultEmail?: string }) {
  const t = useTranslations("signIn");
  const [isPending, startTransition] = useTransition();
  const [isGooglePending, startGoogleTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const formatError = useFormatError();

  function onSubmit(formData: FormData) {
    setError(null);
    startTransition(async () => {
      const result = await sendSignInLink(formData);
      if (result.error) {
        setError(inlineErrorText(result.error, formatError));
        return;
      }
      setSent(true);
    });
  }

  // On success signInWithGoogle redirects and never resolves an object —
  // this only ever runs for the "couldn't even start OAuth" failure case.
  function onGoogleSubmit(formData: FormData) {
    setError(null);
    startGoogleTransition(async () => {
      const result = await signInWithGoogle(formData);
      if (result?.error) {
        setError(inlineErrorText(result.error, formatError));
      }
    });
  }

  if (sent) {
    return (
      <p className="text-body text-neutral-800">
        {t("checkEmail")}
      </p>
    );
  }

  return (
    <div className="flex w-full max-w-xs flex-col gap-300">
      <form action={onSubmit} className="flex flex-col gap-200">
        {next && <input type="hidden" name="next" value={next} />}
        <label className="flex flex-col gap-1">
          <span className="text-small font-medium text-neutral-700">
            {t("email")}
          </span>
          <input
            type="email"
            name="email"
            required
            autoFocus
            defaultValue={defaultEmail}
            className="rounded-sm border border-neutral-300 px-3 py-2 text-body"
          />
        </label>
        {error && <p className="text-small text-danger">{error}</p>}
        <button
          type="submit"
          disabled={isPending}
          className="rounded-sm bg-brand-700 px-3 py-2 text-body font-medium text-neutral-0 hover:bg-brand-800 disabled:opacity-60"
        >
          {isPending ? t("sending") : t("sendLink")}
        </button>
      </form>

      <div className="flex items-center gap-200 text-small text-neutral-500">
        <span className="h-px flex-1 bg-neutral-200" />
        {t("or")}
        <span className="h-px flex-1 bg-neutral-200" />
      </div>

      <form action={onGoogleSubmit}>
        {next && <input type="hidden" name="next" value={next} />}
        <button
          type="submit"
          disabled={isGooglePending}
          className="w-full rounded-sm border border-neutral-300 px-3 py-2 text-body font-medium text-neutral-800 disabled:opacity-60"
        >
          {isGooglePending ? t("redirecting") : t("continueWithGoogle")}
        </button>
      </form>
    </div>
  );
}
