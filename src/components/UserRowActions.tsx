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
  typeToConfirm,
  onConfirm,
}: {
  label: string;
  confirmLabel: string;
  hint: string;
  keepLabel: string;
  pending: boolean;
  /** For what can't be undone: the second press waits until this text is typed. */
  typeToConfirm?: { label: string; expected: string };
  onConfirm: () => Promise<boolean>;
}) {
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState("");
  const typedMatches = !typeToConfirm || typed.trim().toLowerCase() === typeToConfirm.expected.toLowerCase();
  if (!confirming) {
    return (
      <button type="button" disabled={pending} onClick={() => setConfirming(true)} className={buttonClass}>
        {label}
      </button>
    );
  }
  return (
    <div className="flex flex-col items-end gap-100">
      <p className="max-w-sm text-end text-small text-neutral-600">{hint}</p>
      {typeToConfirm && (
        <input
          type="email"
          dir="ltr"
          aria-label={typeToConfirm.label}
          placeholder={typeToConfirm.expected}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          className="w-64 rounded-sm border border-neutral-300 px-3 py-1.5 text-small"
        />
      )}
      <div className="flex flex-wrap items-center gap-200">
        <button
          type="button"
          onClick={() => {
            setConfirming(false);
            setTyped("");
          }}
          className={buttonClass}
        >
          {keepLabel}
        </button>
        <button
          type="button"
          disabled={pending || !typedMatches}
          onClick={() => void onConfirm().then(() => setConfirming(false))}
          className="rounded-sm bg-danger px-3 py-1.5 text-small font-medium text-neutral-0 disabled:opacity-60"
        >
          {confirmLabel}
        </button>
      </div>
    </div>
  );
}

/**
 * A user row's actions on the Manage page's Users tab (#360, #361, #362).
 * Block asks for a second press that names the email; Unblock needs none,
 * since it only gives back what blocking took. Remove can't be undone, so
 * its second press also waits for the email to be typed. Start over
 * archives and deletes nothing, so a second press that says how many
 * budgets move is enough; it's the one action on the App Admin's own row.
 */
export function UserRowActions({
  userId,
  email,
  status,
  isYou,
  ownedBudgets,
  blockUser,
  unblockUser,
  removeUser,
  startOverUser,
}: {
  userId: string;
  email: string;
  status: "active" | "blocked";
  isYou: boolean;
  ownedBudgets: number;
  blockUser: Action;
  unblockUser: Action;
  removeUser: Action;
  startOverUser: Action;
}) {
  const t = useTranslations("manage.users.actions");
  const { pending, error, run } = useUserAction(userId);
  const working = pending ? t("working") : null;

  return (
    <div className="flex flex-col items-end gap-100">
      <div className="flex flex-wrap items-start justify-end gap-200">
        <ConfirmButton
          label={t("startOver")}
          confirmLabel={working ?? (isYou ? t("startOverYourselfConfirm") : t("startOverConfirm", { email }))}
          hint={isYou ? t("startOverYourselfHint", { count: ownedBudgets }) : t("startOverHint", { count: ownedBudgets })}
          keepLabel={t("cancel")}
          pending={pending}
          onConfirm={() => run(startOverUser)}
        />
        {!isYou && (
          <AccessActions
            email={email}
            status={status}
            pending={pending}
            onBlock={() => run(blockUser)}
            onUnblock={() => run(unblockUser)}
            onRemove={() => run(removeUser)}
          />
        )}
      </div>
      {error && (
        <p role="alert" className="text-small text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

/** Block or Unblock, and Remove: never on the App Admin's own row. */
function AccessActions({
  email,
  status,
  pending,
  onBlock,
  onUnblock,
  onRemove,
}: {
  email: string;
  status: "active" | "blocked";
  pending: boolean;
  onBlock: () => Promise<boolean>;
  onUnblock: () => Promise<boolean>;
  onRemove: () => Promise<boolean>;
}) {
  const t = useTranslations("manage.users.actions");
  const working = pending ? t("working") : null;
  return (
    <>
      {status === "blocked" ? (
        <button type="button" disabled={pending} onClick={() => void onUnblock()} className={buttonClass}>
          {working ?? t("unblock")}
        </button>
      ) : (
        <ConfirmButton
          label={t("block")}
          confirmLabel={working ?? t("blockConfirm", { email })}
          hint={t("blockHint")}
          keepLabel={t("keep")}
          pending={pending}
          onConfirm={onBlock}
        />
      )}
      <ConfirmButton
        label={t("remove")}
        confirmLabel={working ?? t("removeConfirm", { email })}
        hint={t("removeHint")}
        keepLabel={t("cancel")}
        pending={pending}
        typeToConfirm={{ label: t("typeEmail"), expected: email }}
        onConfirm={onRemove}
      />
    </>
  );
}
