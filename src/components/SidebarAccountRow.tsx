"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { createPortal } from "react-dom";
import { useLocale, useTranslations } from "next-intl";
import { Icon } from "@/components/Icon";
import { usePopover } from "@/components/usePopover";
import { useServerAction } from "@/components/useServerAction";
import { localeDirection, type Locale } from "@/lib/locale";
import { ACCOUNT_TYPE_GROUPS, isOnBudgetType } from "@/lib/accountTypes";

type SidebarAccount = {
  id: string;
  name: string;
  closed: boolean;
  type: string;
  onBudget: boolean;
  /** Has transactions, so its type can't change (ADR 0050, like YNAB). */
  typeLocked?: boolean;
};

/**
 * One account in the sidebar (#297): the link to its register, plus a
 * pencil that opens a small "Edit account" popover, like YNAB's sidebar.
 *
 * The pencil sits in the row's start padding and only shows on mouse over
 * or keyboard focus, so the list stays calm; on a touch screen, where
 * there's no hover, it's always shown. It stays in the tab order while
 * hidden (opacity, not display), so a keyboard can reach it.
 *
 * The popover renames the account, changes its type while it has no
 * transactions yet, and closes or reopens it, through updateAccount. It
 * replaced the old Accounts page's table (ADR 0055), so it's the one place
 * to edit an account. The type decides on budget (ADR 0050), so the panel
 * only says which it is.
 *
 * A closed account can also be deleted with all its transactions (#335 /
 * ADR 0027), behind typing its name, since that can't be undone. Closing
 * keeps the history; deleting takes it out of the plan.
 */
export function SidebarAccountRow({
  account,
  balance,
  balanceClassName,
  updateAccount,
  deleteAccount,
}: {
  account: SidebarAccount;
  /** The formatted balance, already wrapped for direction by the caller. */
  balance: string;
  balanceClassName: string;
  updateAccount: (formData: FormData) => Promise<void>;
  deleteAccount?: (formData: FormData) => Promise<void>;
}) {
  const t = useTranslations();
  const rtl = localeDirection(useLocale() as Locale) === "rtl";
  const { run, pending, error } = useServerAction(updateAccount);
  const [name, setName] = useState(account.name);
  const [type, setType] = useState(account.type);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const { open, setOpen, position, triggerRef, panelRef } = usePopover({
    width: 256, // matches the panel's w-64
    // Line the panel up with the pencil's start edge: its left in English,
    // its right in Hebrew, so it never runs off the screen edge.
    align: rtl ? "right" : "left",
    onDismiss: () => {
      setName(account.name);
      setType(account.type);
      setConfirmingDelete(false);
    },
  });

  function toggle() {
    setName(account.name);
    setType(account.type);
    setConfirmingDelete(false);
    setOpen((o) => !o);
  }

  async function save(fields: Record<string, string>) {
    try {
      await run({ accountId: account.id, ...fields });
      setOpen(false);
    } catch {
      // error is surfaced via `error`
    }
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fields: Record<string, string> = {};
    const trimmed = name.trim();
    if (trimmed !== account.name) fields.name = trimmed;
    if (type !== account.type) fields.type = type;
    if (Object.keys(fields).length === 0) {
      setOpen(false);
      return;
    }
    void save(fields);
  }

  // An untouched type keeps the account's own status: an account from
  // before ADR 0050 may not match its type's yet.
  const onBudget = type === account.type ? account.onBudget : isOnBudgetType(type);

  const editLabel = t("sidebar.editAccount", { name: account.name });

  return (
    <li className="group relative">
      <Link
        href={`/accounts/${account.id}`}
        className={
          "flex min-h-9 items-center justify-between gap-2 rounded-lg ps-9 pe-3 text-body hover:bg-neutral-100"
        }
      >
        {/* A closed account reads quieter in a lighter text colour, not
            faded with opacity, so it still passes AA contrast. */}
        <span className={"truncate " + (account.closed ? "text-neutral-500" : "text-neutral-700")}>
          {account.name}
        </span>
        <span dir="ltr" className={"shrink-0 " + balanceClassName}>
          {balance}
        </span>
      </Link>
      <button
        ref={triggerRef}
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-haspopup="dialog"
        title={editLabel}
        className={
          "absolute start-1.5 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-md text-neutral-500 transition-opacity hover:bg-neutral-200 hover:text-neutral-800 focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100 " +
          (open ? "opacity-100" : "opacity-0")
        }
      >
        <Icon name="edit" label={editLabel} className="text-[18px]" />
      </button>

      {open &&
        position &&
        createPortal(
          <div
            ref={panelRef}
            role="dialog"
            aria-label={t("sidebar.editAccountTitle")}
            style={{ position: "fixed", top: position.top, left: position.left }}
            className="z-50 w-64 max-w-[calc(100vw-1rem)] rounded-lg border border-neutral-200 bg-neutral-0 p-3 text-start shadow-lg"
          >
            <p className="mb-2 text-small font-medium text-neutral-800">
              {t("sidebar.editAccountTitle")}
            </p>
            <form onSubmit={handleSubmit} className="space-y-2">
              <div>
                <label
                  className="block text-small text-neutral-600"
                  htmlFor={`edit-account-name-${account.id}`}
                >
                  {t("common.name")}
                </label>
                <input
                  id={`edit-account-name-${account.id}`}
                  name="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  autoFocus
                  className="mt-1 w-full rounded-sm border border-neutral-200 px-2 py-1 text-body focus:border-brand-700 focus:outline-hidden focus:ring-1 focus:ring-brand-700"
                />
              </div>
              <div>
                <label
                  className="block text-small text-neutral-600"
                  htmlFor={`edit-account-type-${account.id}`}
                >
                  {t("accounts.type")}
                </label>
                <select
                  id={`edit-account-type-${account.id}`}
                  name="type"
                  value={type}
                  disabled={account.typeLocked}
                  aria-describedby={`edit-account-type-note-${account.id}`}
                  onChange={(e) => setType(e.target.value)}
                  className="mt-1 w-full rounded-sm border border-neutral-200 px-2 py-1 text-body focus:border-brand-700 focus:outline-hidden focus:ring-1 focus:ring-brand-700 disabled:bg-neutral-100 disabled:text-neutral-600"
                >
                  {ACCOUNT_TYPE_GROUPS.map(({ group, types }) => (
                    <optgroup key={group} label={t(`sidebar.groups.${group}`)}>
                      {types.map((value) => (
                        <option key={value} value={value}>
                          {t(`accountTypes.${value}`)}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
                <p
                  id={`edit-account-type-note-${account.id}`}
                  className="mt-1 text-small text-neutral-600"
                >
                  {onBudget ? t("accounts.onBudgetNote") : t("accounts.offBudgetNote")}
                  {account.typeLocked ? ` ${t("accounts.typeLocked")}` : ""}
                </p>
              </div>
              {error && <p className="text-small text-danger">{error}</p>}
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="rounded-sm px-2 py-1 text-small text-neutral-600 hover:bg-neutral-100"
                >
                  {t("common.cancel")}
                </button>
                <button
                  type="submit"
                  disabled={pending}
                  className="rounded-sm bg-brand-700 px-2 py-1 text-small font-medium text-white hover:bg-brand-800 disabled:opacity-50"
                >
                  {t("common.save")}
                </button>
              </div>
            </form>
            <div className="mt-3 flex items-center justify-end gap-2 border-t border-neutral-200 pt-2">
              <button
                type="button"
                disabled={pending}
                onClick={() => save({ closed: account.closed ? "false" : "true" })}
                className={
                  "rounded-sm px-2 py-1 text-small disabled:opacity-50 " +
                  (account.closed
                    ? "text-brand-700 hover:bg-brand-50"
                    : "text-danger hover:bg-danger/10")
                }
              >
                {account.closed ? t("sidebar.reopenAccount") : t("sidebar.closeAccount")}
              </button>
            </div>
            {account.closed && deleteAccount && (
              <DeleteClosedAccount
                account={account}
                deleteAccount={deleteAccount}
                confirming={confirmingDelete}
                setConfirming={setConfirmingDelete}
                onDeleted={() => setOpen(false)}
              />
            )}
          </div>,
          document.body,
        )}
    </li>
  );
}

/**
 * The Delete step for a closed account (#335 / ADR 0027): a button that
 * opens a type-the-name confirmation, the same guard Delete budget uses.
 * Leaves the account's own register if that's where you were, since the
 * page is gone once the account is.
 */
function DeleteClosedAccount({
  account,
  deleteAccount,
  confirming,
  setConfirming,
  onDeleted,
}: {
  account: SidebarAccount;
  deleteAccount: (formData: FormData) => Promise<void>;
  confirming: boolean;
  setConfirming: (confirming: boolean) => void;
  onDeleted: () => void;
}) {
  const t = useTranslations();
  const router = useRouter();
  const pathname = usePathname();
  const { run, pending, error } = useServerAction(deleteAccount);
  const [confirmText, setConfirmText] = useState("");

  async function handleDelete() {
    if (pending) return;
    try {
      await run({ accountId: account.id });
    } catch {
      return; // shown via `error`
    }
    onDeleted();
    if (pathname?.startsWith(`/accounts/${account.id}`)) router.push("/accounts/all");
  }

  if (!confirming) {
    return (
      <div className="mt-2 flex justify-end">
        <button
          type="button"
          onClick={() => setConfirming(true)}
          className="rounded-sm px-2 py-1 text-small text-danger hover:bg-danger/10"
        >
          {t("sidebar.deleteThisAccount")}
        </button>
      </div>
    );
  }

  return (
    <div className="mt-2 space-y-1.5 rounded-sm border border-danger/40 bg-danger/5 p-2">
      <p className="text-small text-neutral-800">
        {t.rich("sidebar.deleteThisAccountWarning", {
          name: account.name,
          strong: (chunks) => <bdi className="font-semibold">{chunks}</bdi>,
        })}
      </p>
      <input
        value={confirmText}
        onChange={(e) => setConfirmText(e.target.value)}
        autoFocus
        placeholder={account.name}
        aria-label={t("sidebar.deleteThisAccountConfirmLabel", { name: account.name })}
        className="w-full rounded-sm border border-neutral-200 px-2 py-1 text-small focus:border-danger focus:outline-hidden focus:ring-1 focus:ring-danger"
      />
      {error && <p className="text-small text-danger">{error}</p>}
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={() => {
            setConfirming(false);
            setConfirmText("");
          }}
          className="rounded-sm px-2 py-1 text-small text-neutral-600 hover:bg-neutral-100"
        >
          {t("common.cancel")}
        </button>
        <button
          type="button"
          disabled={confirmText.trim() !== account.name || pending}
          onClick={handleDelete}
          className="rounded-sm bg-danger px-2 py-1 text-small font-medium text-white hover:bg-danger/90 disabled:opacity-50"
        >
          {pending ? t("sidebar.deletingThisAccount") : t("sidebar.deleteThisAccount")}
        </button>
      </div>
    </div>
  );
}
