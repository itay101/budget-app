"use client";

import Link from "next/link";
import { useState } from "react";
import { createPortal } from "react-dom";
import { useLocale, useTranslations } from "next-intl";
import { Icon } from "@/components/Icon";
import { usePopover } from "@/components/usePopover";
import { useServerAction } from "@/components/useServerAction";
import { localeDirection, type Locale } from "@/lib/locale";

type SidebarAccount = { id: string; name: string; closed: boolean };

/**
 * One account in the sidebar (#297): the link to its register, plus a
 * pencil that opens a small "Edit account" popover, like YNAB's sidebar.
 *
 * The pencil sits in the row's start padding and only shows on mouse over
 * or keyboard focus, so the list stays calm; on a touch screen, where
 * there's no hover, it's always shown. It stays in the tab order while
 * hidden (opacity, not display), so a keyboard can reach it.
 *
 * The popover renames the account and closes or reopens it, through the
 * same updateAccount action as the Accounts page, which keeps the rest
 * (type, on-budget) and links there for them.
 */
export function SidebarAccountRow({
  account,
  balance,
  balanceClassName,
  updateAccount,
}: {
  account: SidebarAccount;
  /** The formatted balance, already wrapped for direction by the caller. */
  balance: string;
  balanceClassName: string;
  updateAccount: (formData: FormData) => Promise<void>;
}) {
  const t = useTranslations();
  const rtl = localeDirection(useLocale() as Locale) === "rtl";
  const { run, pending, error } = useServerAction(updateAccount);
  const [name, setName] = useState(account.name);
  const { open, setOpen, position, triggerRef, panelRef } = usePopover({
    width: 256, // matches the panel's w-64
    // Line the panel up with the pencil's start edge: its left in English,
    // its right in Hebrew, so it never runs off the screen edge.
    align: rtl ? "right" : "left",
    onDismiss: () => setName(account.name),
  });

  function toggle() {
    setName(account.name);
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
    const trimmed = name.trim();
    if (trimmed === account.name) {
      setOpen(false);
      return;
    }
    void save({ name: trimmed });
  }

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
            <div className="mt-3 flex items-center justify-between gap-2 border-t border-neutral-200 pt-2">
              <Link
                href="/accounts"
                onClick={() => setOpen(false)}
                className="text-small text-brand-700 hover:underline"
              >
                {t("sidebar.moreAccountSettings")}
              </Link>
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
          </div>,
          document.body,
        )}
    </li>
  );
}
