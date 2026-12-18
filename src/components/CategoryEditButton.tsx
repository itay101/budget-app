"use client";

import { useTranslations } from "next-intl";
import { useCategoryDelete } from "@/components/DeleteCategoryDialog";
import { RowEditPopover, showOnRowHover, type RowMoves } from "@/components/RowEditPopover";
import { useServerAction } from "@/components/useServerAction";

/**
 * A budget row's category pencil (#299): shows on mouse over the row and
 * opens an edit box to rename the category, move it up or down in its
 * group, hide or unhide it, or delete it. A Payment Category's name
 * follows its card, so its box has no name field and it doesn't move.
 * Used by the group sections and the Hidden section alike.
 */
export function CategoryEditButton({
  category,
  renameCategory,
  setCategoryHidden,
  moves,
}: {
  category: { id: string; name: string; hidden: boolean; payment: boolean };
  renameCategory: (formData: FormData) => Promise<void>;
  setCategoryHidden: (formData: FormData) => Promise<void>;
  moves?: RowMoves;
}) {
  const t = useTranslations("budget.category");
  const tDelete = useTranslations("budget.deleteCategory");
  const rename = useServerAction(renameCategory);
  const hide = useServerAction(setCategoryHidden);
  const remove = useCategoryDelete(category);

  async function toggleHidden(close: () => void) {
    try {
      await hide.run({ categoryId: category.id, hidden: String(!category.hidden) });
      close();
    } catch {
      // error is surfaced via hide.error
    }
  }

  return (
    <>
      <RowEditPopover
        triggerLabel={t("edit")}
        triggerClassName={showOnRowHover}
        title={t("editTitle")}
        nameLabel={t("nameLabel")}
        name={category.name}
        nameNote={category.payment ? t("paymentName") : undefined}
        pending={rename.pending || hide.pending}
        error={rename.error || hide.error}
        onRename={(name) => rename.run({ categoryId: category.id, name })}
        moves={moves}
        footer={(close) => (
          <>
            <button
              type="button"
              onClick={() => toggleHidden(close)}
              disabled={hide.pending}
              className="rounded-sm px-2 py-1 text-small text-neutral-700 hover:bg-neutral-100 disabled:opacity-50"
            >
              {category.hidden ? t("unhide") : t("hide")}
            </button>
            {remove.canDelete && (
              <button
                type="button"
                onClick={() => {
                  close();
                  remove.start();
                }}
                className="rounded-sm px-2 py-1 text-small text-danger hover:bg-danger/10"
              >
                {tDelete("title")}
              </button>
            )}
          </>
        )}
      />
      {remove.dialog}
    </>
  );
}
