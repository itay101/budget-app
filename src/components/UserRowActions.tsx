"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { inlineErrorText, useFormatError } from "@/components/useServerAction";
import type { InlineActionError } from "@/lib/userErrorInfo";

type Result = { error?: InlineActionError };
type Action = (formData: FormData) => Promise<Result>;

const buttonClass =
  "rounded-sm border border-neutral-300 px-3 py-1.5 text-small font-medium text-neutral-700 hover:bg-neutral-100 disabled:opacity-60";

/** Runs a row's action for one User, keeping whether it's running and its refusal. */
function useUserAction(userId: string) {
  const formatError = useFormatError();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: Action): Promise<boolean> {
    setPending(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.set("userId", userId);
      const result = await action(formData);
      if (result.error) setError(inlineErrorText(result.error, formatError));
      return !result.error;
    } catch (err) {
      setError(formatError(err));
      return false;
    } finally {
      setPending(false);
    }
  }

  return { pending, error, run };
}

/**
 * A button that asks for a second press before it acts: the second
 * button's label names what happens and to whom, with a hint under it,
 * and the first press can be called off.
 */
function ConfirmButton({
  label,
  confirmLabel,
  hint,
  keepLabel,
  pending,
  onConfirm,
}: {
  label: string;
  confirmLabel: string;
  hint: string;
  keepLabel: string;
  pending: boolean;
  onConfirm: () => Promise<boolean>;
}) {
  const [confirming, setConfirming] = useState(false);
  if (!confirming) {
    return (
      <button type="button" disabled={pending} onClick={() => setConfirming(true)} className={buttonClass}>
        {label}
      </button>
    );
  }
  return (
    <div className="flex flex-col items-end gap-100">
      <div className="flex flex-wrap items-center gap-200">
        <button type="button" onClick={() => setConfirming(false)} className={buttonClass}>
          {keepLabel}
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() => void onConfirm().then(() => setConfirming(false))}
          className="rounded-sm bg-danger px-3 py-1.5 text-small font-medium text-neutral-0 disabled:opacity-60"
        >
          {confirmLabel}
        </button>
      </div>
      <p className="text-small text-neutral-600">{hint}</p>
    </div>
  );
}

/**
 * A user row's actions on the Manage page's Users tab (#360). Block asks
 * for a second press that names the email; Unblock needs none, since it
 * only gives back what blocking took.
 */
export function UserRowActions({
  userId,
  email,
  status,
  blockUser,
  unblockUser,
}: {
  userId: string;
  email: string;
  status: "active" | "blocked";
  blockUser: Action;
  unblockUser: Action;
}) {
  const t = useTranslations("manage.users.actions");
  const { pending, error, run } = useUserAction(userId);

  return (
    <div className="flex flex-col items-end gap-100">
      {status === "blocked" ? (
        <button type="button" disabled={pending} onClick={() => void run(unblockUser)} className={buttonClass}>
          {pending ? t("working") : t("unblock")}
        </button>
      ) : (
        <ConfirmButton
          label={t("block")}
          confirmLabel={pending ? t("working") : t("blockConfirm", { email })}
          hint={t("blockHint")}
          keepLabel={t("keep")}
          pending={pending}
          onConfirm={() => run(blockUser)}
        />
      )}
      {error && (
        <p role="alert" className="text-small text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
