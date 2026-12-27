"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Icon } from "@/components/Icon";
import { usePopover } from "@/components/usePopover";
import { useServerAction } from "@/components/useServerAction";
import type { CurrencyCode } from "@/lib/currencies";
import { CollaboratorManager, type CollaboratorActions } from "@/components/CollaboratorManager";
import { BudgetTemplateDialog } from "@/components/BudgetTemplateDialog";
import { FreshStartDialog } from "@/components/FreshStartDialog";

type Collaborator = { userId: string; email: string };
type PendingInvite = { id: string; email: string };
type BudgetOption = {
  id: string;
  name: string;
  currency: string;
  isOwner: boolean;
  ownerEmail: string;
  isDefault: boolean;
  archived: boolean;
  collaborators: Collaborator[];
  pendingInvites: PendingInvite[];
};
type CurrencyOption = { code: CurrencyCode; name: string };

/** The inline form that renames the current budget, in place of the sidebar's budget button. */
function BudgetRenameForm({
  draft,
  onDraftChange,
  pending,
  error,
  onSubmit,
  onCancel,
}: {
  draft: string;
  onDraftChange: (draft: string) => void;
  pending: boolean;
  error: string | null;
  onSubmit: (e: React.FormEvent<HTMLFormElement>) => void;
  onCancel: () => void;
}) {
  const t = useTranslations();
  return (
    <div>
      <form onSubmit={onSubmit} className="flex items-center gap-1">
        <input
          value={draft}
          onChange={(e) => onDraftChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") onCancel();
          }}
          autoFocus
          aria-label={t("sidebar.budgetName")}
          className="min-w-0 flex-1 rounded-sm border border-neutral-200 px-2 py-1 text-small focus:border-brand-700 focus:outline-hidden focus:ring-1 focus:ring-brand-700"
        />
        <button
          type="submit"
          disabled={pending}
          title={t("common.save")}
          className="shrink-0 rounded-sm px-1.5 py-1 text-small text-brand-700 hover:bg-brand-700/10"
        >
          <Icon name="check" label={t("common.save")} />
        </button>
        <button
          type="button"
          onClick={onCancel}
          title={t("common.cancel")}
          className="shrink-0 rounded-sm px-1.5 py-1 text-small text-neutral-600 hover:bg-neutral-100"
        >
          <Icon name="close" label={t("common.cancel")} />
        </button>
      </form>
      {error && <p className="mt-1 text-small text-danger">{error}</p>}
    </div>
  );
}

/** The new-budget form: a name and a currency no budget has yet, then on to the template picker. */
function NewBudgetForm({
  availableCurrencies,
  pending,
  onSubmit,
  onCancel,
}: {
  availableCurrencies: CurrencyOption[];
  pending: boolean;
  onSubmit: (e: React.FormEvent<HTMLFormElement>) => void;
  onCancel: () => void;
}) {
  const t = useTranslations();
  return (
    <form
      onSubmit={onSubmit}
      className="space-y-2 rounded-sm border border-neutral-200 p-2"
    >
      <div>
        <label
          className="block text-small text-neutral-600"
          htmlFor="new-budget-name"
        >
          {t("common.name")}
        </label>
        <input
          id="new-budget-name"
          name="name"
          required
          autoFocus
          className="mt-1 w-full rounded-sm border border-neutral-200 px-2 py-1 text-body focus:border-brand-700 focus:outline-hidden focus:ring-1 focus:ring-brand-700"
        />
      </div>
      <div>
        <label
          className="block text-small text-neutral-600"
          htmlFor="new-budget-currency"
        >
          {t("budgetSwitcher.currency")}
        </label>
        <select
          id="new-budget-currency"
          name="currency"
          defaultValue={availableCurrencies[0]?.code}
          className="mt-1 w-full rounded-sm border border-neutral-200 px-2 py-1 text-body focus:border-brand-700 focus:outline-hidden focus:ring-1 focus:ring-brand-700"
        >
          {availableCurrencies.map((c) => (
            <option key={c.code} value={c.code}>
              {c.code} — {t(`currencies.${c.code}`)}
            </option>
          ))}
        </select>
      </div>
      <div className="flex justify-end gap-2 pt-1">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-sm px-2 py-1 text-small text-neutral-600 hover:bg-neutral-100"
        >
          {t("common.cancel")}
        </button>
        <button
          type="submit"
          disabled={pending}
          className="rounded-sm bg-brand-700 px-2 py-1 text-small font-medium text-white hover:bg-brand-800 disabled:opacity-50"
        >
          {t("budgetSwitcher.chooseTemplate")}
        </button>
      </div>
    </form>
  );
}

/**
 * The current budget's first letter in a small teal tile (Mint, #293), so
 * the switcher reads as a menu button rather than a text field. Decorative:
 * the button's name is the budget's name beside it.
 */
function BudgetInitial({ name }: { name: string }) {
  const initial = Array.from(name.trim())[0]?.toUpperCase() ?? "?";
  return (
    <span
      aria-hidden="true"
      className="grid size-7 shrink-0 place-items-center rounded-md bg-brand-100 text-small font-bold text-brand-900"
    >
      {initial}
    </span>
  );
}

/**
 * The switcher menu's footer: the statement tool (#342), which works on the
 * current budget, and "Make a Fresh Start" (ADR 0029) for a current budget
 * the user owns that isn't already an archive.
 */
function BudgetMenuFooter({
  budgets,
  currentBudgetId,
  setMenuOpen,
  setFreshStarting,
}: {
  budgets: BudgetOption[];
  currentBudgetId: string;
  setMenuOpen: (open: boolean) => void;
  setFreshStarting: (open: boolean) => void;
}) {
  const t = useTranslations();
  const current = budgets.find((b) => b.id === currentBudgetId);
  const canFreshStart = Boolean(current?.isOwner && !current.archived);
  const onClose = () => setMenuOpen(false);
  const onFreshStart = () => {
    setMenuOpen(false);
    setFreshStarting(true);
  };
  return (
    <div className="mt-2 border-t border-neutral-200 pt-2">
      <Link
        href="/statements"
        onClick={onClose}
        className="flex w-full items-center gap-1.5 rounded-sm px-2 py-1 text-small font-medium text-brand-700 hover:bg-brand-700/10"
      >
        <Icon name="receipt_long" /> {t("budgetSwitcher.suggestFromStatements")}
      </Link>
      {canFreshStart && (
        <button
          type="button"
          onClick={onFreshStart}
          className="flex w-full items-center gap-1.5 rounded-sm px-2 py-1 text-start text-small font-medium text-brand-700 hover:bg-brand-700/10"
        >
          <Icon name="restart_alt" /> {t("budgetSwitcher.makeFreshStart")}
        </button>
      )}
    </div>
  );
}

/**
 * An owned budget's name in the list. A Fresh Start's archive (ADR 0029)
 * has a long name ("Home (Archived 2026-12-27)"), so it wraps instead of
 * being cut off, with a small "Archived" tag under it.
 */
function BudgetRowName({ budget }: { budget: BudgetOption }) {
  const t = useTranslations();
  if (!budget.archived) return <span className="block truncate">{budget.name}</span>;
  return (
    <>
      <span className="block break-words">{budget.name}</span>
      {/* Hidden from screen readers: the name already says "Archived". */}
      <span aria-hidden="true" className="mt-0.5 inline-block rounded-full bg-neutral-100 px-1.5 text-[10px] font-medium text-neutral-600">
        {t("budgetSwitcher.archived")}
      </span>
    </>
  );
}

/**
 * The pencil on the current budget's row in the open menu that starts
 * renaming it (#297: moved off the sidebar, beside the budget button).
 */
function RenameBudgetButton({ shown, onClick }: { shown: boolean; onClick: () => void }) {
  const t = useTranslations();
  if (!shown) return null;
  return (
    <button
      type="button"
      onClick={onClick}
      title={t("sidebar.renameBudget")}
      className="shrink-0 rounded-sm p-1 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-600"
    >
      <Icon name="edit" label={t("sidebar.renameBudget")} />
    </button>
  );
}

/**
 * Sidebar control for which budget (= which currency) the app is
 * currently showing — click to switch to another existing budget, or open
 * a new one. Same popover pattern as AddAccountPopover/MoveMoneyPopover.
 *
 * Owns switching/renaming/creating/deleting a budget, each via its own
 * `useServerAction` (#95) so one action's pending/error state never
 * blocks another. Collaborator/invite/ownership-transfer management for
 * an owned budget's expanded row is delegated to `<CollaboratorManager>`
 * (#96, #109) rather than folded into this component's state — it has
 * its own `useServerAction` instances, so acting on a budget's
 * collaborators never disables this list's rename/delete/switch
 * controls.
 *
 * The "new budget" currency <select> only ever lists currencies no budget
 * has claimed yet (`availableCurrencies`, computed server-side from the
 * full budget list), so a duplicate currency can't even be submitted from
 * this form — createBudget's own check is what actually enforces it.
 *
 * The current budget is renamed from its own row in the open menu (a
 * pencil beside its star, #297), which swaps the header button for an
 * inline name field — e.g. "My main budget (₪)", where the currency
 * symbol is shown but not itself editable: it's fixed for a budget's
 * lifetime by createBudget's uniqueness guard. Only an Owner's row has
 * the pencil, matching renameBudget's ownership check.
 *
 * The budget list (Variant A from #59's prototype, per #76) is grouped
 * into "Your budgets" and "Shared with you". An owned row expands in
 * place into its CollaboratorManager. Each owned row also keeps its
 * delete (trash) icon — deliberately hard to trigger by accident,
 * requiring you to type the budget's exact name to confirm (deleteBudget
 * enforces the same check server-side, since this popover isn't the only
 * way to call it). A shared row has neither affordance: it shows the
 * Owner's email and a visible "Leave" action instead, since only Owners
 * can delete budgets or manage collaborators (CONTEXT.md).
 *
 * Every row, owned or shared, has a star that marks it as the user's
 * default Budget (#189), the one they land on after signing out or on a
 * new device. The star is filled on the current default, and clicking it
 * there clears the default. Setting a default doesn't switch budgets.
 *
 * The menu's footer has "Make a Fresh Start" (ADR 0029) for the current
 * budget when the user owns it and it isn't already an archive, as in
 * YNAB's plan menu. A Fresh Start's archives stay in the lists with an
 * "Archived" tag and can be opened or deleted like any other budget.
 */
export function BudgetSwitcherList({
  currentBudget,
  currencySymbol,
  budgets,
  availableCurrencies,
  switchBudget,
  setDefaultBudget,
  createBudget,
  renameBudget,
  deleteBudget,
  freshStartBudget,
  sendInvite,
  cancelInvite,
  resendInvite,
  removeCollaborator,
  transferOwnership,
  leaveBudget,
}: CollaboratorActions & {
  currentBudget: { id: string; name: string; currency: string };
  currencySymbol: string;
  budgets: BudgetOption[];
  availableCurrencies: CurrencyOption[];
  switchBudget: (formData: FormData) => Promise<void>;
  setDefaultBudget: (formData: FormData) => Promise<void>;
  createBudget: (formData: FormData) => Promise<void>;
  renameBudget: (formData: FormData) => Promise<void>;
  deleteBudget: (formData: FormData) => Promise<void>;
  freshStartBudget: (formData: FormData) => Promise<void>;
  leaveBudget: (formData: FormData) => Promise<void>;
}) {
  const [freshStarting, setFreshStarting] = useState(false);
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState(currentBudget.name);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmText, setConfirmText] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const t = useTranslations();
  const switchAction = useServerAction(switchBudget);
  const defaultAction = useServerAction(setDefaultBudget);
  const renameAction = useServerAction(renameBudget);
  const deleteAction = useServerAction(deleteBudget);
  const leaveAction = useServerAction(leaveBudget);

  const pending = [switchAction, defaultAction, renameAction, deleteAction, leaveAction].some(
    (action) => action.pending,
  );
  // Rename shows its own error beside its field.
  const actionError = [switchAction, defaultAction, deleteAction, leaveAction].find(
    (action) => action.error,
  )?.error;
  const { open, setOpen, position, triggerRef, panelRef } = usePopover({
    width: 256, // matches the popover's w-64
    onDismiss: () => {
      setAdding(false);
      setDeletingId(null);
      setExpandedId(null);
    },
  });
  // Name + currency from the new-budget form, held while the template
  // dialog (outside the popover) is open.
  const [newBudget, setNewBudget] = useState<{ name: string; currency: string } | null>(null);
  const owned = budgets.filter((b) => b.isOwner);
  const shared = budgets.filter((b) => !b.isOwner);

  useEffect(() => {
    setNameDraft(currentBudget.name);
  }, [currentBudget.id, currentBudget.name]);

  async function handleSwitch(budgetId: string) {
    if (budgetId === currentBudget.id) {
      setOpen(false);
      return;
    }
    try {
      await switchAction.run({ budgetId });
      setOpen(false);
    } catch {
      // error is surfaced via switchAction.error
    }
  }

  function handleChooseTemplate(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    setNewBudget({
      name: String(formData.get("name")),
      currency: String(formData.get("currency")),
    });
    setAdding(false);
    setOpen(false);
  }


  async function handleToggleDefault(budget: BudgetOption) {
    try {
      await defaultAction.run({ budgetId: budget.isDefault ? "" : budget.id });
    } catch {
      // error is surfaced via defaultAction.error
    }
  }

  function defaultToggle(budget: BudgetOption) {
    const label = budget.isDefault
      ? t("budgetSwitcher.isDefault", { name: budget.name })
      : t("budgetSwitcher.setDefault", { name: budget.name });
    return (
      <button
        type="button"
        disabled={pending}
        onClick={() => handleToggleDefault(budget)}
        title={label}
        aria-pressed={budget.isDefault}
        className={
          "shrink-0 rounded-sm p-1 hover:bg-neutral-100 " +
          (budget.isDefault ? "text-warning" : "text-neutral-500 hover:text-neutral-600")
        }
      >
        <Icon name="star" filled={budget.isDefault} label={label} />
      </button>
    );
  }

  function cancelRename() {
    setRenaming(false);
    setNameDraft(currentBudget.name);
  }

  async function handleRenameSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmed = nameDraft.trim();
    if (!trimmed || trimmed === currentBudget.name) {
      cancelRename();
      return;
    }
    try {
      await renameAction.run({ budgetId: currentBudget.id, name: trimmed });
      setRenaming(false);
    } catch {
      // error is surfaced via renameAction.error
    }
  }

  async function handleDelete(budgetId: string) {
    try {
      await deleteAction.run({ budgetId, confirmName: confirmText });
      setDeletingId(null);
      setConfirmText("");
      setOpen(false);
    } catch {
      // error is surfaced via deleteAction.error
    }
  }

  function toggleExpanded(budgetId: string) {
    setExpandedId((cur) => (cur === budgetId ? null : budgetId));
  }

  async function handleLeave(budgetId: string) {
    try {
      await leaveAction.run({ budgetId });
      setOpen(false);
    } catch {
      // error is surfaced via leaveAction.error
    }
  }

  return (
    <>
      {renaming ? (
        <BudgetRenameForm
          draft={nameDraft}
          onDraftChange={setNameDraft}
          pending={pending}
          error={renameAction.error}
          onSubmit={handleRenameSubmit}
          onCancel={cancelRename}
        />
      ) : (
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="flex min-h-12 w-full min-w-0 items-center gap-2.5 rounded-lg border border-neutral-200 bg-neutral-50 px-2.5 text-start text-body font-medium hover:bg-neutral-100"
        >
          <BudgetInitial name={currentBudget.name} />
          <span className="min-w-0 flex-1 truncate text-neutral-800">
            {currentBudget.name}{" "}
            <span className="text-neutral-600">({currencySymbol})</span>
          </span>
          <Icon name="unfold_more" className="shrink-0 text-neutral-500" />
        </button>
      )}

      {open &&
        position &&
        createPortal(
          <div
            ref={panelRef}
            style={{ position: "fixed", top: position.top, left: position.left }}
            className="z-50 w-64 max-w-[calc(100vw-1rem)] rounded-lg border border-neutral-200 bg-neutral-0 p-3 text-start shadow-lg"
          >
            {actionError && (
              <p className="mb-2 rounded-sm bg-danger/10 px-2 py-1 text-small text-danger">
                {actionError}
              </p>
            )}

            <div className="mb-2">
              <p className="mb-1 px-2 text-small font-medium uppercase tracking-wide text-neutral-600">
                {t("budgetSwitcher.yourBudgets")}
              </p>

              {!adding && availableCurrencies.length > 0 && (
                <button
                  type="button"
                  onClick={() => setAdding(true)}
                  className="flex w-full items-center gap-1 rounded-sm px-2 py-1 text-start text-small font-medium text-brand-700 hover:bg-brand-700/10"
                >
                  <Icon name="add" /> {t("budgetSwitcher.newBudget")}
                </button>
              )}

              {!adding && availableCurrencies.length === 0 && (
                <p className="px-2 text-small text-neutral-600">
                  {t("budgetSwitcher.allCurrenciesTaken")}
                </p>
              )}

              {adding && (
                <NewBudgetForm
                  availableCurrencies={availableCurrencies}
                  pending={pending}
                  onSubmit={handleChooseTemplate}
                  onCancel={() => setAdding(false)}
                />
              )}

              <ul className="mt-1 space-y-0.5">
                {owned.map((b) =>
                  deletingId === b.id ? (
                    <li
                      key={b.id}
                      className="space-y-1.5 rounded-sm border border-danger/40 bg-danger/5 p-2"
                    >
                      <p className="text-small text-neutral-800">
                        {t.rich("budgetSwitcher.deletePrompt", {
                          name: b.name,
                          strong: (chunks) => <span className="font-semibold">{chunks}</span>,
                        })}
                      </p>
                      <input
                        value={confirmText}
                        onChange={(e) => setConfirmText(e.target.value)}
                        autoFocus
                        placeholder={b.name}
                        aria-label={t("budgetSwitcher.deleteConfirmLabel", { name: b.name })}
                        className="w-full rounded-sm border border-neutral-200 px-2 py-1 text-small focus:border-danger focus:outline-hidden focus:ring-1 focus:ring-danger"
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setDeletingId(null);
                            setConfirmText("");
                          }}
                          className="rounded-sm px-2 py-1 text-small text-neutral-600 hover:bg-neutral-100"
                        >
                          {t("common.cancel")}
                        </button>
                        <button
                          type="button"
                          disabled={confirmText !== b.name || pending}
                          onClick={() => handleDelete(b.id)}
                          className="rounded-sm bg-danger px-2 py-1 text-small font-medium text-white hover:bg-danger/90 disabled:opacity-50"
                        >
                          {t("budgetSwitcher.delete")}
                        </button>
                      </div>
                    </li>
                  ) : (
                    <li key={b.id} className="rounded-sm">
                      <div
                        className={
                          "flex items-center gap-1 rounded-sm px-2 py-1 text-small " +
                          (b.id === currentBudget.id
                            ? "bg-brand-700/10 font-medium text-brand-700"
                            : "text-neutral-800 hover:bg-neutral-100")
                        }
                      >
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => handleSwitch(b.id)}
                          className="min-w-0 flex-1 text-start"
                        >
                          <BudgetRowName budget={b} />
                        </button>
                        {defaultToggle(b)}
                        <RenameBudgetButton
                          shown={b.id === currentBudget.id}
                          onClick={() => {
                            setOpen(false);
                            setRenaming(true);
                          }}
                        />
                        {b.collaborators.length > 0 && (
                          <span
                            className="flex shrink-0 items-center gap-0.5 text-neutral-600"
                            title={t("budgetSwitcher.collaboratorCount", { count: b.collaborators.length })}
                          >
                            <Icon name="group" className="text-[16px]" />
                            {b.collaborators.length}
                          </span>
                        )}
                        {b.pendingInvites.length > 0 && (
                          <span className="shrink-0 rounded-full bg-warning/15 px-1.5 text-[10px] font-medium text-warning">
                            {t("budgetSwitcher.pendingCount", { count: b.pendingInvites.length })}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => toggleExpanded(b.id)}
                          title={t("budgetSwitcher.manageCollaborators")}
                          className="shrink-0 rounded-sm p-1 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-600"
                        >
                          <Icon
                            name={expandedId === b.id ? "expand_less" : "person_add"}
                            label={t("budgetSwitcher.manageCollaborators")}
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDeletingId(b.id);
                            setConfirmText("");
                          }}
                          title={t("budgetSwitcher.deleteBudget")}
                          className="shrink-0 rounded-sm p-1 text-neutral-500 hover:bg-danger/10 hover:text-danger"
                        >
                          <Icon name="delete" label={t("budgetSwitcher.deleteBudget")} />
                        </button>
                      </div>

                      {expandedId === b.id && (
                        <CollaboratorManager
                          budgetId={b.id}
                          collaborators={b.collaborators}
                          pendingInvites={b.pendingInvites}
                          sendInvite={sendInvite}
                          cancelInvite={cancelInvite}
                          resendInvite={resendInvite}
                          removeCollaborator={removeCollaborator}
                          transferOwnership={transferOwnership}
                        />
                      )}
                    </li>
                  ),
                )}
              </ul>
            </div>

            {shared.length > 0 && (
              <div>
                <p className="mb-1 px-2 text-small font-medium uppercase tracking-wide text-neutral-600">
                  {t("budgetSwitcher.sharedWithYou")}
                </p>
                <ul className="space-y-0.5">
                  {shared.map((b) => (
                    <li
                      key={b.id}
                      className={
                        "group flex items-center gap-1 rounded-sm px-2 py-1 text-small " +
                        (b.id === currentBudget.id
                          ? "bg-brand-700/10 font-medium text-brand-700"
                          : "text-neutral-800 hover:bg-neutral-100")
                      }
                    >
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => handleSwitch(b.id)}
                        title={b.name}
                        className="min-w-0 flex-1 text-start"
                      >
                        <span className="block truncate">
                          {b.name}{" "}
                          <span className="text-neutral-600">
                            · {b.ownerEmail}
                          </span>
                        </span>
                      </button>
                      {defaultToggle(b)}
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => handleLeave(b.id)}
                        className="shrink-0 rounded-sm px-1.5 py-0.5 text-[11px] font-medium text-danger hover:bg-danger/10"
                      >
                        {t("budgetSwitcher.leave")}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <BudgetMenuFooter
              budgets={budgets}
              currentBudgetId={currentBudget.id}
              setMenuOpen={setOpen}
              setFreshStarting={setFreshStarting}
            />
          </div>,
          document.body,
        )}
      <FreshStartDialog
        open={freshStarting}
        budget={currentBudget}
        freshStartBudget={freshStartBudget}
        onClose={() => setFreshStarting(false)}
      />
      {newBudget && (
        <BudgetTemplateDialog
          budget={newBudget}
          createBudget={createBudget}
          onClose={() => setNewBudget(null)}
        />
      )}
    </>
  );
}
