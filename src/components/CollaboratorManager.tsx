"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@/components/Icon";
import { inlineErrorText, useFormatError, useServerAction } from "@/components/useServerAction";
import type { InlineActionError } from "@/lib/userErrorInfo";

type Collaborator = { userId: string; email: string };
type PendingInvite = { id: string; email: string };

/**
 * The server actions CollaboratorManager needs — factored out so
 * BudgetSwitcherList (which receives these from Sidebar and forwards
 * them straight through, unused itself) can declare the same shape once
 * instead of repeating each action's signature in its own props type.
 */
export type CollaboratorActions = {
  sendInvite: (formData: FormData) => Promise<{ error?: InlineActionError }>;
  cancelInvite: (formData: FormData) => Promise<void>;
  resendInvite: (formData: FormData) => Promise<{ error?: InlineActionError }>;
  removeCollaborator: (formData: FormData) => Promise<void>;
  transferOwnership: (formData: FormData) => Promise<void>;
};

type RunAction<T> = (fields: Record<string, string | undefined>) => Promise<T>;

/**
 * CollaboratorManager's two error lines and the two ways it runs an action
 * into them, in the reader's language (#199):
 *
 * - `runInvite` is for an action that reports failure inline (an
 *   `{ error }` return, e.g. sendInvite/resendInvite) as well as by
 *   throwing; it shows the error under the invite form and says whether
 *   the action succeeded.
 * - `runAction` is for an action that reports failure only by throwing
 *   (cancelInvite/removeCollaborator/transferOwnership). It clears the
 *   action error first so a stale error from a previous, different action
 *   can't linger over this one's outcome (each `useServerAction` only
 *   clears its own `.error` on success, so reading three of them by fixed
 *   priority, the bug this replaced, could keep showing a resolved
 *   cancelInvite failure after a later remove/transfer succeeded, or hide
 *   that action's own error).
 */
function useCollaboratorErrors() {
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const formatError = useFormatError();

  async function runInvite(
    run: RunAction<{ error?: InlineActionError } | undefined>,
    fields: Record<string, string | undefined>,
  ): Promise<boolean> {
    try {
      const error = (await run(fields))?.error;
      setInviteError(error === undefined ? null : inlineErrorText(error, formatError));
      return error === undefined;
    } catch (err) {
      setInviteError(formatError(err));
      return false;
    }
  }

  async function runAction(
    run: RunAction<unknown>,
    fields: Record<string, string | undefined>,
  ): Promise<void> {
    setActionError(null);
    try {
      await run(fields);
    } catch (err) {
      setActionError(formatError(err));
    }
  }

  return { inviteError, actionError, runInvite, runAction };
}

/** True if any of the given `useServerAction` results is still in flight. */
function anyPending(...actions: { pending: boolean }[]): boolean {
  return actions.some((a) => a.pending);
}

/**
 * A single pending invite's row — its own resend/cancel handlers, so
 * CollaboratorManager itself doesn't grow a branch per row action.
 */
function PendingInviteRow({
  invite,
  disabled,
  onResend,
  onCancel,
}: {
  invite: PendingInvite;
  disabled: boolean;
  onResend: (inviteId: string) => void;
  onCancel: (inviteId: string) => void;
}) {
  const t = useTranslations("collaborators");
  return (
    <div className="flex items-center gap-1.5">
      <span className="min-w-0 flex-1 truncate text-small text-neutral-600">
        {invite.email}
      </span>
      <span className="shrink-0 text-[10px] text-neutral-600">{t("pending")}</span>
      <button
        type="button"
        disabled={disabled}
        onClick={() => onResend(invite.id)}
        title={t("resendInvite")}
        className="shrink-0 rounded-sm p-0.5 text-neutral-400 hover:bg-brand-700/10 hover:text-brand-700"
      >
        <Icon name="send" className="text-[16px]" label={t("resendInvite")} />
      </button>
      <button
        type="button"
        disabled={disabled}
        onClick={() => onCancel(invite.id)}
        title={t("cancelInvite")}
        className="shrink-0 rounded-sm p-0.5 text-neutral-400 hover:bg-danger/10 hover:text-danger"
      >
        <Icon name="close" className="text-[16px]" label={t("cancelInvite")} />
      </button>
    </div>
  );
}

/**
 * A single collaborator's own row — owns its "transfer ownership"
 * confirmation step in-place (rather than a shared confirm state in
 * CollaboratorManager) so confirming for one collaborator never affects
 * another row, the same per-row-state approach PendingInviteRow already
 * takes for resend/cancel.
 */
function CollaboratorRow({
  collaborator,
  disabled,
  onRemove,
  onTransferOwnership,
}: {
  collaborator: Collaborator;
  disabled: boolean;
  onRemove: (userId: string) => void;
  onTransferOwnership: (userId: string) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const t = useTranslations("collaborators");
  const tc = useTranslations("common");

  if (confirming) {
    return (
      <div className="space-y-1.5 rounded-sm border border-brand-700/30 bg-brand-700/5 p-1.5">
        <p className="text-small text-neutral-800">
          {t.rich("transferPrompt", {
            email: collaborator.email,
            strong: (chunks) => <span className="font-semibold">{chunks}</span>,
          })}
        </p>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setConfirming(false)}
            className="rounded-sm px-2 py-1 text-small text-neutral-600 hover:bg-neutral-100"
          >
            {tc("cancel")}
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onTransferOwnership(collaborator.userId)}
            className="rounded-sm bg-brand-700 px-2 py-1 text-small font-medium text-white hover:bg-brand-800 disabled:opacity-50"
          >
            {t("makeOwner")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1.5">
      <span className="min-w-0 flex-1 truncate text-small text-neutral-800">
        {collaborator.email}
      </span>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setConfirming(true)}
        title={t("transferOwnership")}
        className="shrink-0 rounded-sm p-0.5 text-neutral-400 hover:bg-brand-700/10 hover:text-brand-700"
      >
        <Icon name="swap_horiz" className="text-[16px]" label={t("transferOwnership")} />
      </button>
      <button
        type="button"
        disabled={disabled}
        onClick={() => onRemove(collaborator.userId)}
        title={t("removeCollaborator")}
        className="shrink-0 rounded-sm p-0.5 text-neutral-400 hover:bg-danger/10 hover:text-danger"
      >
        <Icon name="close" className="text-[16px]" label={t("removeCollaborator")} />
      </button>
    </div>
  );
}

/** The invite-by-email form under a budget's collaborators, with its own error line. */
function InviteForm({
  draft,
  onDraftChange,
  pending,
  error,
  onSubmit,
}: {
  draft: string;
  onDraftChange: (draft: string) => void;
  pending: boolean;
  error: string | null;
  onSubmit: (e: React.FormEvent<HTMLFormElement>) => void;
}) {
  const t = useTranslations("collaborators");
  return (
    <>
      <form onSubmit={onSubmit} className="flex items-center gap-1 pt-1">
        <input
          value={draft}
          onChange={(e) => onDraftChange(e.target.value)}
          type="email"
          required
          placeholder={t("invitePlaceholder")}
          aria-label={t("inviteLabel")}
          className="min-w-0 flex-1 rounded-sm border border-neutral-200 bg-neutral-0 px-2 py-1 text-small focus:border-brand-700 focus:outline-hidden focus:ring-1 focus:ring-brand-700"
        />
        <button
          type="submit"
          disabled={pending}
          className="shrink-0 rounded-sm bg-brand-700 px-2 py-1 text-small font-medium text-white hover:bg-brand-800 disabled:opacity-50"
        >
          {t("invite")}
        </button>
      </form>
      {error && <p className="text-small text-danger">{error}</p>}
    </>
  );
}

/**
 * Invite-by-email, cancel-invite, remove-collaborator, and
 * transfer-ownership UI for a single owned budget — rendered inside
 * BudgetSwitcherList's expanded row (#96, #109). Owns its own
 * `useServerAction` instances (#95) so acting on one budget's
 * collaborators never disables another budget's rename/delete controls,
 * or another expanded row's own invite form.
 */
export function CollaboratorManager({
  budgetId,
  collaborators,
  pendingInvites,
  sendInvite,
  cancelInvite,
  resendInvite,
  removeCollaborator,
  transferOwnership,
}: CollaboratorActions & {
  budgetId: string;
  collaborators: Collaborator[];
  pendingInvites: PendingInvite[];
}) {
  const [inviteDraft, setInviteDraft] = useState("");
  const t = useTranslations("collaborators");
  const { inviteError, actionError, runInvite, runAction } = useCollaboratorErrors();
  const inviteAction = useServerAction(sendInvite);
  const cancelInviteAction = useServerAction(cancelInvite);
  const resendInviteAction = useServerAction(resendInvite);
  const removeCollaboratorAction = useServerAction(removeCollaborator);
  const transferOwnershipAction = useServerAction(transferOwnership);

  const pending = anyPending(
    inviteAction,
    cancelInviteAction,
    resendInviteAction,
    removeCollaboratorAction,
    transferOwnershipAction,
  );

  async function handleInvite(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const sent = await runInvite(inviteAction.run, { budgetId, email: inviteDraft });
    if (sent) setInviteDraft("");
  }

  async function handleCancelInvite(inviteId: string) {
    await runAction(cancelInviteAction.run, { inviteId });
  }

  async function handleResendInvite(inviteId: string) {
    await runInvite(resendInviteAction.run, { inviteId });
  }

  async function handleRemoveCollaborator(userId: string) {
    await runAction(removeCollaboratorAction.run, { budgetId, userId });
  }

  async function handleTransferOwnership(userId: string) {
    await runAction(transferOwnershipAction.run, { budgetId, userId });
  }

  return (
    <div className="ms-2 mt-1 space-y-1.5 rounded-sm border border-neutral-200 bg-neutral-100 p-2">
      {actionError && (
        <p className="rounded-sm bg-danger/10 px-2 py-1 text-small text-danger">
          {actionError}
        </p>
      )}
      {collaborators.map((c) => (
        <CollaboratorRow
          key={c.userId}
          collaborator={c}
          disabled={pending}
          onRemove={handleRemoveCollaborator}
          onTransferOwnership={handleTransferOwnership}
        />
      ))}
      {pendingInvites.map((invite) => (
        <PendingInviteRow
          key={invite.id}
          invite={invite}
          disabled={pending}
          onResend={handleResendInvite}
          onCancel={handleCancelInvite}
        />
      ))}
      {collaborators.length === 0 && pendingInvites.length === 0 && (
        <p className="text-small text-neutral-600">{t("none")}</p>
      )}
      <InviteForm
        draft={inviteDraft}
        onDraftChange={setInviteDraft}
        pending={pending}
        error={inviteError}
        onSubmit={handleInvite}
      />
    </div>
  );
}
