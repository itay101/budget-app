"use client";

import { useState, type MouseEvent } from "react";
import { Icon } from "@/components/Icon";
import { formatError, useServerAction } from "@/components/useServerAction";
import { formatMilliunitsLtr } from "@/lib/money";
import type { DeleteCategoryPreview } from "@/lib/deleteCategory";

type CategoryOption = { id: string; name: string };
type GroupOption = { id: string; name: string; categories: CategoryOption[] };

/**
 * Trash control + confirm dialog for hard-deleting a category (ADR 0012).
 * Opens next to Hide/Unhide in the inline rename row. With no transactions,
 * assigned money returns to Ready to Assign; with transactions, a
 * replacement picker is required. No undo window — confirm is the only gate.
 */
export function DeleteCategoryDialog({
  categoryId,
  categoryName,
  currency,
  replacementGroups,
  getPreview,
  deleteCategory,
  onDeleted,
  disabled = false,
}: {
  categoryId: string;
  categoryName: string;
  currency: string;
  replacementGroups: GroupOption[];
  getPreview: (categoryId: string) => Promise<DeleteCategoryPreview>;
  deleteCategory: (formData: FormData) => Promise<void>;
  onDeleted: () => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<DeleteCategoryPreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [replacementCategoryId, setReplacementCategoryId] = useState("");
  const deleteAction = useServerAction(deleteCategory);

  function close() {
    setOpen(false);
    setPreview(null);
    setPreviewError(null);
    setReplacementCategoryId("");
    setLoadingPreview(false);
  }

  async function openDialog() {
    if (disabled || loadingPreview) return;
    setOpen(true);
    setPreview(null);
    setPreviewError(null);
    setReplacementCategoryId("");
    setLoadingPreview(true);
    try {
      setPreview(await getPreview(categoryId));
    } catch (err) {
      setPreviewError(formatError(err));
    } finally {
      setLoadingPreview(false);
    }
  }

  async function handleConfirm() {
    if (!preview) return;
    if (preview.transactionCount > 0 && !replacementCategoryId) return;
    try {
      await deleteAction.run({
        categoryId,
        ...(replacementCategoryId ? { replacementCategoryId } : {}),
      });
      close();
      onDeleted();
    } catch {
      // error is surfaced via deleteAction.error
    }
  }

  const needsReplacement = (preview?.transactionCount ?? 0) > 0;
  const canConfirm =
    !!preview &&
    !loadingPreview &&
    !deleteAction.pending &&
    (!needsReplacement || !!replacementCategoryId);

  return (
    <>
      <button
        type="button"
        onClick={openDialog}
        disabled={disabled || loadingPreview}
        title="Delete category"
        className="shrink-0 rounded-sm p-1 text-neutral-400 hover:bg-danger/10 hover:text-danger disabled:opacity-50"
      >
        <Icon name="delete" label="Delete category" />
      </button>

      {open && (
        <DeleteCategoryConfirm
          categoryId={categoryId}
          categoryName={categoryName}
          currency={currency}
          replacementGroups={replacementGroups}
          preview={preview}
          previewError={previewError}
          loadingPreview={loadingPreview}
          needsReplacement={needsReplacement}
          replacementCategoryId={replacementCategoryId}
          onReplacementChange={setReplacementCategoryId}
          pending={deleteAction.pending}
          error={deleteAction.error}
          canConfirm={canConfirm}
          onCancel={close}
          onConfirm={handleConfirm}
        />
      )}
    </>
  );
}

function DeleteCategoryConfirm({
  categoryId,
  categoryName,
  currency,
  replacementGroups,
  preview,
  previewError,
  loadingPreview,
  needsReplacement,
  replacementCategoryId,
  onReplacementChange,
  pending,
  error,
  canConfirm,
  onCancel,
  onConfirm,
}: {
  categoryId: string;
  categoryName: string;
  currency: string;
  replacementGroups: GroupOption[];
  preview: DeleteCategoryPreview | null;
  previewError: string | null;
  loadingPreview: boolean;
  needsReplacement: boolean;
  replacementCategoryId: string;
  onReplacementChange: (value: string) => void;
  pending: boolean;
  error: string | null;
  canConfirm: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  function dismissBackdrop(e: MouseEvent<HTMLDivElement>) {
    if (e.target === e.currentTarget && !pending) onCancel();
  }

  return (
    <div
      role="dialog"
      aria-labelledby={`delete-category-title-${categoryId}`}
      className="fixed inset-0 z-50 flex items-end justify-center bg-neutral-900/40 p-200 sm:items-center"
      onClick={dismissBackdrop}
    >
      <div className="w-full max-w-md space-y-3 rounded-lg border border-neutral-200 bg-neutral-0 p-300 shadow-lg">
        <h2
          id={`delete-category-title-${categoryId}`}
          className="text-body font-semibold text-neutral-800"
        >
          Delete <bdi>{categoryName}</bdi>?
        </h2>
        <ConfirmBody
          categoryId={categoryId}
          currency={currency}
          replacementGroups={replacementGroups}
          preview={preview}
          previewError={previewError}
          loadingPreview={loadingPreview}
          needsReplacement={needsReplacement}
          replacementCategoryId={replacementCategoryId}
          onReplacementChange={onReplacementChange}
        />
        {error && <p className="text-small text-danger">{error}</p>}
        <ConfirmActions
          pending={pending}
          canConfirm={canConfirm}
          onCancel={onCancel}
          onConfirm={onConfirm}
        />
      </div>
    </div>
  );
}

function ConfirmBody({
  categoryId,
  currency,
  replacementGroups,
  preview,
  previewError,
  loadingPreview,
  needsReplacement,
  replacementCategoryId,
  onReplacementChange,
}: {
  categoryId: string;
  currency: string;
  replacementGroups: GroupOption[];
  preview: DeleteCategoryPreview | null;
  previewError: string | null;
  loadingPreview: boolean;
  needsReplacement: boolean;
  replacementCategoryId: string;
  onReplacementChange: (value: string) => void;
}) {
  if (loadingPreview) {
    return <p className="text-small text-neutral-600">Checking this category…</p>;
  }
  if (previewError) {
    return <p className="text-small text-danger">{previewError}</p>;
  }
  if (!preview) return null;
  if (needsReplacement) {
    return (
      <ReplacementPicker
        categoryId={categoryId}
        transactionCount={preview.transactionCount}
        replacementGroups={replacementGroups}
        value={replacementCategoryId}
        onChange={onReplacementChange}
      />
    );
  }
  return <NoTransactionsCopy preview={preview} currency={currency} />;
}

function ConfirmActions({
  pending,
  canConfirm,
  onCancel,
  onConfirm,
}: {
  pending: boolean;
  canConfirm: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="flex justify-end gap-2 pt-1">
      <button
        type="button"
        onClick={onCancel}
        disabled={pending}
        className="rounded-sm px-2 py-1 text-small text-neutral-600 hover:bg-neutral-100 disabled:opacity-50"
      >
        Cancel
      </button>
      <button
        type="button"
        onClick={onConfirm}
        disabled={!canConfirm}
        className="rounded-sm bg-danger px-2 py-1 text-small font-medium text-white hover:bg-danger/90 disabled:opacity-50"
      >
        {pending ? "Deleting…" : "Delete category"}
      </button>
    </div>
  );
}

function NoTransactionsCopy({
  preview,
  currency,
}: {
  preview: DeleteCategoryPreview;
  currency: string;
}) {
  if (preview.assignedMonthCount === 0) {
    return (
      <p className="text-small text-neutral-700">
        This category has no transactions. Deleting it can&apos;t be undone.
      </p>
    );
  }
  return (
    <p className="text-small text-neutral-700">
      This category has no transactions.{" "}
      {formatMilliunitsLtr(preview.assignedMilliunits, currency)} assigned across{" "}
      {preview.assignedMonthCount}{" "}
      {preview.assignedMonthCount === 1 ? "month" : "months"} will return to Ready
      to Assign. This can&apos;t be undone.
    </p>
  );
}

function ReplacementPicker({
  categoryId,
  transactionCount,
  replacementGroups,
  value,
  onChange,
}: {
  categoryId: string;
  transactionCount: number;
  replacementGroups: GroupOption[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="space-y-2">
      <p className="text-small text-neutral-700">
        Move {transactionCount}{" "}
        {transactionCount === 1 ? "transaction" : "transactions"} and assignments
        to…
      </p>
      <label
        className="block text-small text-neutral-600"
        htmlFor={`replacement-${categoryId}`}
      >
        Replacement category
      </label>
      <select
        id={`replacement-${categoryId}`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required
        className="w-full rounded-sm border border-neutral-200 px-2 py-1 text-body focus:border-brand-700 focus:outline-hidden focus:ring-1 focus:ring-brand-700"
      >
        <option value="">Choose a category</option>
        {replacementGroups.map((group) => {
          const options = group.categories.filter((c) => c.id !== categoryId);
          if (options.length === 0) return null;
          return (
            <optgroup key={group.id} label={group.name}>
              {options.map((c) => (
                <option key={c.id} value={c.id}>
                  {`\u2068${c.name}\u2069`}
                </option>
              ))}
            </optgroup>
          );
        })}
      </select>
      <p className="text-small text-neutral-600">
        This permanently deletes the category. There is no undo.
      </p>
    </div>
  );
}
