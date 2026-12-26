"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { useLocale, useTranslations } from "next-intl";
import { Icon } from "@/components/Icon";
import { useServerAction } from "@/components/useServerAction";
import { useEscapeKey } from "@/components/useEscapeKey";

/**
 * YNAB's "Make a Fresh Start" (ADR 0029), opened from the budget switcher
 * for a budget the user owns: says what carries over and what doesn't,
 * asks the new budget's name (the current name to start with), and makes
 * it. Rendered outside the switcher popover, like BudgetTemplateDialog,
 * so the popover's outside-click dismissal doesn't close it.
 */
export function FreshStartDialog({
  open,
  ...props
}: {
  open: boolean;
  budget: { id: string; name: string };
  freshStartBudget: (formData: FormData) => Promise<void>;
  onClose: () => void;
}) {
  // Mounted only while open, so the name field starts from the current
  // budget's name each time.
  return open ? <FreshStartForm {...props} /> : null;
}

function FreshStartForm({
  budget,
  freshStartBudget,
  onClose,
}: {
  budget: { id: string; name: string };
  freshStartBudget: (formData: FormData) => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState(budget.name);
  const { run, pending, error } = useServerAction(freshStartBudget);
  const t = useTranslations("freshStart");
  const tc = useTranslations("common");
  const locale = useLocale();

  useEscapeKey(onClose, !pending);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    try {
      await run({ budgetId: budget.id, name: name.trim(), locale });
      onClose();
    } catch {
      // error is surfaced via `error`, in the footer
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-800/40 p-4">
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="fresh-start-title"
        onSubmit={handleSubmit}
        className="flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-lg bg-neutral-0 shadow-xl"
      >
        <div className="flex items-center justify-between border-b border-neutral-200 px-300 py-200">
          <h2 id="fresh-start-title" className="text-h3 font-semibold text-neutral-800">
            {t("title")}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            title={tc("close")}
            className="rounded-sm p-1 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-600 disabled:opacity-50"
          >
            <Icon name="close" label={tc("close")} className="text-h3" />
          </button>
        </div>

        <div className="space-y-200 overflow-y-auto p-300 text-body text-neutral-800">
          <p>{t("intro", { name: budget.name })}</p>
          <div className="grid gap-200 sm:grid-cols-2">
            <div>
              <p className="text-small font-semibold text-neutral-800">{t("keepsTitle")}</p>
              <p className="mt-0.5 text-small text-neutral-600">{t("keeps")}</p>
            </div>
            <div>
              <p className="text-small font-semibold text-neutral-800">{t("clearsTitle")}</p>
              <p className="mt-0.5 text-small text-neutral-600">{t("clears")}</p>
            </div>
          </div>
          <p className="rounded-md bg-brand-100 px-2 py-1.5 text-small text-brand-900">{t("balances")}</p>
          <p className="text-small text-neutral-600">{t("archive")}</p>
          <div>
            <label htmlFor="fresh-start-name" className="block text-small text-neutral-600">
              {t("newName")}
            </label>
            <input
              id="fresh-start-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              autoFocus
              className="mt-1 w-full rounded-sm border border-neutral-200 px-2 py-1 text-body focus:border-brand-700 focus:outline-hidden focus:ring-1 focus:ring-brand-700"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-neutral-200 px-300 py-200">
          {error && (
            <p role="alert" className="me-auto text-small text-danger">
              {error}
            </p>
          )}
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            className="rounded-sm border border-neutral-200 px-3 py-1.5 text-small font-medium text-neutral-800 hover:bg-neutral-100 disabled:opacity-50"
          >
            {tc("cancel")}
          </button>
          <button
            type="submit"
            disabled={pending || !name.trim()}
            className="rounded-sm bg-brand-700 px-3 py-1.5 text-small font-medium text-white hover:bg-brand-800 disabled:opacity-50"
          >
            {pending ? t("making") : t("submit")}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
