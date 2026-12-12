"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { Icon } from "@/components/Icon";
import { useServerAction } from "@/components/useServerAction";
import { useEscapeKey } from "@/components/useEscapeKey";
import { CategoryOptgroups } from "@/components/CategoryOptions";
import { formatMilliunitsLtr } from "@/lib/money";
import type { CategoryDeleteInfo } from "@/lib/categoryMerge";

type ReplacementGroup = { id: string; name: string; categories: { id: string; name: string }[] };

/** What the budget page provides for Delete Category (ADR 0012). */
interface CategoryDeleteValue {
  deleteCategory: (formData: FormData) => Promise<void>;
  /** Keyed by category id. A category missing here can't be deleted. */
  info: Record<string, CategoryDeleteInfo>;
  replacementOptions: ReplacementGroup[];
  currency: string;
}

const CategoryDeleteContext = createContext<CategoryDeleteValue | null>(null);

/**
 * Hands Delete Category's action and figures to every rename row's trash
 * button on the budget page, in the group sections and the Hidden section
 * alike, without threading them through each section's props.
 */
export function CategoryDeleteProvider({ value, children }: { value: CategoryDeleteValue; children: ReactNode }) {
  return <CategoryDeleteContext.Provider value={value}>{children}</CategoryDeleteContext.Provider>;
}

/**
 * The trash icon in a category's inline rename row, next to Hide or
 * Unhide. Renders nothing for a category that can't be deleted: Inflow:
 * Ready to Assign and Payment Categories are never in `info`
 * (getCategoryDeleteInfo), so callers don't check for them.
 */
export function DeleteCategoryButton({
  category,
  disabled = false,
}: {
  category: { id: string; name: string };
  disabled?: boolean;
}) {
  const t = useTranslations("budget.deleteCategory");
  const [open, setOpen] = useState(false);
  const categoryDelete = useContext(CategoryDeleteContext);
  const info = categoryDelete?.info[category.id];
  if (!categoryDelete || !info) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        disabled={disabled}
        title={t("title")}
        className="shrink-0 rounded-sm p-1 text-neutral-400 hover:bg-danger/10 hover:text-danger disabled:opacity-50"
      >
        <Icon name="delete" label={t("title")} />
      </button>
      {open && (
        <DeleteCategoryDialog
          category={category}
          info={info}
          currency={categoryDelete.currency}
          replacementOptions={categoryDelete.replacementOptions}
          deleteCategory={categoryDelete.deleteCategory}
          onClose={() => setOpen(false)}
          // The row itself disappears once the page revalidates.
          onDeleted={() => setOpen(false)}
        />
      )}
    </>
  );
}

/**
 * Delete Category's confirm dialog (ADR 0012). With no transactions it
 * says how much returns to Ready to Assign, and over how many months.
 * With transactions it requires a replacement, picked from the budget's
 * categories grouped like the budget page, hidden ones under "Hidden".
 * The server counts the transactions again, so a refusal shows here.
 */
export function DeleteCategoryDialog({
  category,
  info,
  currency,
  replacementOptions,
  deleteCategory,
  onClose,
  onDeleted,
}: {
  category: { id: string; name: string };
  info: CategoryDeleteInfo;
  currency: string;
  replacementOptions: ReplacementGroup[];
  deleteCategory: (formData: FormData) => Promise<void>;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const t = useTranslations("budget.deleteCategory");
  const tCommon = useTranslations("common");
  const [replacementId, setReplacementId] = useState("");
  const { run, pending, error } = useServerAction(deleteCategory);
  const needsReplacement = info.transactionCount > 0;
  const options = replacementOptions
    .map((group) => ({ ...group, categories: group.categories.filter((c) => c.id !== category.id) }))
    .filter((group) => group.categories.length > 0);

  useEscapeKey(onClose, !pending);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // React events bubble through the portal into the rename form this
    // dialog was opened from, which would otherwise submit too.
    e.stopPropagation();
    if (needsReplacement && !replacementId) return;
    try {
      await run({ categoryId: category.id, replacementCategoryId: replacementId || undefined });
      onDeleted();
    } catch {
      // error is surfaced via `error`
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-800/40 p-4">
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-category-title"
        onSubmit={handleSubmit}
        className="w-full max-w-md space-y-200 rounded-lg bg-neutral-0 p-300 shadow-xl"
      >
        <h2 id="delete-category-title" className="text-h3 font-semibold text-neutral-800">
          {t.rich("heading", { category: category.name, bdi: (chunks) => <bdi>{chunks}</bdi> })}
        </h2>

        {needsReplacement ? (
          <label className="block space-y-1 text-body text-neutral-800">
            <span>
              {t("moveTo", { count: info.transactionCount })}
            </span>
            <select
              required
              value={replacementId}
              onChange={(e) => setReplacementId(e.target.value)}
              className="w-full rounded-sm border border-neutral-200 px-2 py-1 text-body"
            >
              <option value="" disabled>
                {t("choose")}
              </option>
              <CategoryOptgroups groups={options} />
            </select>
          </label>
        ) : (
          <p className="text-body text-neutral-800">
            {info.monthCount === 0
              ? t("empty")
              : t("returns", { amount: formatMilliunitsLtr(info.assignedTotal, currency), months: info.monthCount })}
          </p>
        )}
        <p className="text-small text-neutral-600">{t("cantUndo")}</p>

        {error && <p className="text-small text-danger">{error}</p>}

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            className="rounded-sm px-200 py-1 text-body text-neutral-600 hover:bg-neutral-100 disabled:opacity-50"
          >
            {tCommon("cancel")}
          </button>
          <button
            type="submit"
            disabled={pending || (needsReplacement && !replacementId)}
            className="rounded-sm bg-danger px-200 py-1 text-body font-medium text-neutral-0 hover:bg-danger/90 disabled:opacity-50"
          >
            {t("title")}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
