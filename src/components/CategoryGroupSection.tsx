"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { AddCategoryPopover } from "@/components/AddCategoryPopover";
import { GroupAutoAssignPopover } from "@/components/GroupAutoAssignPopover";
import { Icon } from "@/components/Icon";
import { BudgetCategoryRow } from "@/components/BudgetCategoryRow";
import { CategoryRenameForm } from "@/components/CategoryRenameForm";
import { DeleteCategoryButton } from "@/components/DeleteCategoryDialog";
import type { TargetActions } from "@/components/TargetEditor";
import { useServerAction } from "@/components/useServerAction";
import { formatMilliunitsLtr } from "@/lib/money";
import { totalNeeded } from "@/lib/targetDisplay";
import type { BudgetCategoryRow as CategoryRow } from "@/lib/budget";

type CategoryOption = { id: string; name: string; available: number };
type GroupOption = { id: string; name: string; categories: CategoryOption[] };

// The dataTransfer MIME type used to carry a dragged category's id between
// CategoryGroupSection instances — every group renders one of these, and a
// drag started in one has to be readable by the onDrop of any other.
const DRAG_TYPE = "application/x-category-id";

const nameInputClass =
  "min-w-0 flex-1 rounded-sm border border-neutral-200 px-2 py-1 text-small focus:border-brand-700 focus:outline-hidden focus:ring-1 focus:ring-brand-700";

/**
 * One category group's header + category rows on the budget page.
 *
 * Owns drag-and-drop for its categories: each row is draggable by its grip
 * handle, and both individual rows (drop = insert before) and the group's
 * body (drop on empty space = append to the end) are drop targets, backed
 * by the `moveCategory` action. This covers both reordering within a group
 * and moving a category into a different group — dropping into another
 * group's section calls the same action with that group's id.
 *
 * Also owns renaming, both for the group itself and for each category —
 * a pencil icon toggles an inline input + ✓/✕ (same pattern as the
 * sidebar's budget rename control).
 *
 * Each row has a Target cell (#171) that expands the row's target editor
 * in place, below the row's grid. Under a quick filter other than All the
 * section also lists the group's matching hidden categories, marked with
 * an icon and with Unhide in place of Hide.
 */
export function CategoryGroupSection({
  groupId,
  groupName,
  categories,
  isEmpty,
  locked = false,
  month,
  currency,
  createCategory,
  renameCategoryGroup,
  renameCategory,
  deleteCategoryGroup,
  moveCategory,
  setBudgeted,
  setCategoryHidden,
  transferAvailable,
  targetActions,
  categoryOptions,
}: {
  groupId: string;
  groupName: string;
  categories: CategoryRow[];
  // Whether the group has *no* categories at all — including hidden ones,
  // which are filtered out of `categories` for display but still count.
  // Drives the delete button: a group holding only hidden categories isn't
  // really empty, even though it renders with no visible rows.
  isEmpty: boolean;
  /** Credit Card Payments: the group follows its accounts, so it can't be edited. */
  locked?: boolean;
  month: string;
  currency: string;
  createCategory: (formData: FormData) => Promise<void>;
  renameCategoryGroup: (formData: FormData) => Promise<void>;
  renameCategory: (formData: FormData) => Promise<void>;
  deleteCategoryGroup: (formData: FormData) => Promise<void>;
  moveCategory: (formData: FormData) => Promise<void>;
  setBudgeted: (formData: FormData) => Promise<void>;
  setCategoryHidden: (formData: FormData) => Promise<void>;
  transferAvailable: (formData: FormData) => Promise<void>;
  targetActions: TargetActions;
  categoryOptions: GroupOption[];
}) {
  const needed = totalNeeded(categories);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [groupDragOver, setGroupDragOver] = useState(false);

  const [groupRenaming, setGroupRenaming] = useState(false);
  const [groupNameDraft, setGroupNameDraft] = useState(groupName);

  const [renamingCategoryId, setRenamingCategoryId] = useState<string | null>(
    null,
  );

  const moveAction = useServerAction(moveCategory);
  const deleteGroupAction = useServerAction(deleteCategoryGroup);
  const renameGroupAction = useServerAction(renameCategoryGroup);
  const hideCategoryAction = useServerAction(setCategoryHidden);

  const pending =
    moveAction.pending ||
    deleteGroupAction.pending ||
    renameGroupAction.pending ||
    hideCategoryAction.pending;
  const error =
    moveAction.error ||
    deleteGroupAction.error ||
    renameGroupAction.error ||
    hideCategoryAction.error;

  function move(categoryId: string, beforeCategoryId: string | null) {
    moveAction
      .run({
        categoryId,
        targetGroupId: groupId,
        beforeCategoryId: beforeCategoryId ?? undefined,
      })
      .catch(() => {
        // error is surfaced via moveAction.error
      });
  }

  /** Called once the user has confirmed in GroupHeading. */
  function handleDeleteGroup() {
    deleteGroupAction.run({ categoryGroupId: groupId }).catch(() => {
      // error is surfaced via deleteGroupAction.error
    });
  }

  function cancelGroupRename() {
    setGroupRenaming(false);
    setGroupNameDraft(groupName);
  }

  async function handleGroupRenameSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmed = groupNameDraft.trim();
    if (!trimmed || trimmed === groupName) {
      cancelGroupRename();
      return;
    }
    try {
      await renameGroupAction.run({ categoryGroupId: groupId, name: trimmed });
      setGroupRenaming(false);
    } catch {
      // error is surfaced via renameGroupAction.error
    }
  }

  async function handleHideCategory(categoryId: string, hidden: boolean) {
    try {
      await hideCategoryAction.run({ categoryId, hidden: String(hidden) });
      setRenamingCategoryId(null);
    } catch {
      // error is surfaced via hideCategoryAction.error
    }
  }

  function categoryNameCell(category: CategoryRow) {
    return renamingCategoryId === category.id ? (
      <CategoryRenameForm
        category={category}
        renameCategory={renameCategory}
        onClose={() => setRenamingCategoryId(null)}
        extra={
          <>
            <HideToggleButton
              hidden={category.hidden}
              disabled={pending}
              onClick={() => handleHideCategory(category.id, !category.hidden)}
            />
            <DeleteCategoryButton
              category={category}
              disabled={pending}
            />
          </>
        }
      />
    ) : (
      <CategoryNameDisplay category={category} onEdit={() => setRenamingCategoryId(category.id)} />
    );
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        setGroupDragOver(true);
      }}
      onDragLeave={() => setGroupDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setGroupDragOver(false);
        const draggedId = e.dataTransfer.getData(DRAG_TYPE);
        if (!draggedId) return;
        move(draggedId, null);
      }}
      className={groupDragOver ? "bg-brand-700/5" : undefined}
    >
      {error && (
        <p className="bg-danger/10 px-200 py-1 text-small text-danger">
          {error}
        </p>
      )}
      <div className="group/header flex items-center gap-2 border-b border-neutral-200 bg-neutral-50 px-200 py-2 text-body font-semibold text-neutral-800">
        {groupRenaming ? (
          <GroupRenameForm
            draft={groupNameDraft}
            onDraftChange={setGroupNameDraft}
            pending={pending}
            onSubmit={handleGroupRenameSubmit}
            onCancel={cancelGroupRename}
          />
        ) : (
          <>
            <GroupHeading
              groupId={groupId}
              groupName={groupName}
              locked={locked}
              isEmpty={isEmpty}
              pending={pending}
              month={month}
              currency={currency}
              needed={needed}
              createCategory={createCategory}
              onRename={() => {
                setGroupNameDraft(groupName);
                setGroupRenaming(true);
              }}
              onDelete={handleDeleteGroup}
            />
            <GroupNeeded needed={needed} currency={currency} />
          </>
        )}
      </div>

      {categories.map((category) => (
        <BudgetCategoryRow
          key={category.id}
          category={category}
          month={month}
          currency={currency}
          setBudgeted={setBudgeted}
          transferAvailable={transferAvailable}
          targetActions={targetActions}
          categoryOptions={categoryOptions}
          onDragOver={(e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
            setDragOverId(category.id);
          }}
          onDragLeave={() =>
            setDragOverId((id) => (id === category.id ? null : id))
          }
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setDragOverId(null);
            const draggedId = e.dataTransfer.getData(DRAG_TYPE);
            if (!draggedId || draggedId === category.id) return;
            move(draggedId, category.id);
          }}
          className={dragOverId === category.id ? "border-t-2 border-t-brand-700" : ""}
          nameCell={categoryNameCell(category)}
        />
      ))}
    </div>
  );
}

/** The inline form that renames a category group. */
function GroupRenameForm({
  draft,
  onDraftChange,
  pending,
  onSubmit,
  onCancel,
}: {
  draft: string;
  onDraftChange: (value: string) => void;
  pending: boolean;
  onSubmit: (e: React.FormEvent<HTMLFormElement>) => void;
  onCancel: () => void;
}) {
  const t = useTranslations();
  return (
    <form
      onSubmit={onSubmit}
      className="flex min-w-0 flex-1 items-center gap-1 normal-case tracking-normal"
    >
      <input
        value={draft}
        onChange={(e) => onDraftChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") onCancel();
        }}
        autoFocus
        aria-label={t("budget.group.nameLabel")}
        className={nameInputClass}
      />
      <button
        type="submit"
        disabled={pending}
        title={t("common.save")}
        className="shrink-0 rounded-sm px-1.5 py-1 text-small text-brand-700 hover:bg-brand-700/10 disabled:opacity-50"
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
  );
}

/** A category's name in its row, with the drag handle (not for payment
 * categories, which follow their accounts), a hidden marker, and the
 * pencil that opens CategoryRenameForm. */
function CategoryNameDisplay({ category, onEdit }: { category: CategoryRow; onEdit: () => void }) {
  const t = useTranslations("budget.category");
  return (
    <div className="group col-span-2 flex items-center gap-1.5 text-neutral-800 sm:col-span-1">
      {!category.payment && (
        <span
          draggable
          onDragStart={(e) => {
            e.dataTransfer.setData(DRAG_TYPE, category.id);
            e.dataTransfer.effectAllowed = "move";
          }}
          title={t("drag")}
          className="shrink-0 cursor-grab select-none text-neutral-400 hover:text-neutral-600 active:cursor-grabbing"
        >
          <Icon name="drag_indicator" label={t("drag")} />
        </span>
      )}
      <span className="truncate">
        <bdi>{category.name}</bdi>
      </span>
      {category.hidden && (
        <span title={t("hidden")} className="shrink-0 text-neutral-400">
          <Icon name="visibility_off" label={t("hidden")} />
        </span>
      )}
      <button
        type="button"
        onClick={onEdit}
        title={t("edit")}
        className="shrink-0 rounded-sm p-1 text-neutral-400 opacity-0 hover:bg-neutral-100 hover:text-neutral-600 focus:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100"
      >
        <Icon name="edit" label={t("edit")} />
      </button>
    </div>
  );
}

/** The group's name and its buttons. A locked group is Credit Card Payments:
 * it follows its accounts, so it can't be renamed, added to, or deleted. */
function GroupHeading({
  groupId,
  groupName,
  locked,
  isEmpty,
  pending,
  month,
  currency,
  needed,
  createCategory,
  onRename,
  onDelete,
}: {
  groupId: string;
  groupName: string;
  locked: boolean;
  isEmpty: boolean;
  pending: boolean;
  month: string;
  currency: string;
  needed: number;
  createCategory: (formData: FormData) => Promise<void>;
  onRename: () => void;
  onDelete: () => void;
}) {
  const t = useTranslations("budget.group");
  return (
    <>
      <span>
        <bdi>{groupName}</bdi>
      </span>
      {/* The group's tools fade in on hover or focus where there's a mouse
          (Mint redesign, #292); on touch screens they always show. */}
      <span className="flex items-center gap-0.5 text-small font-normal transition-opacity focus-within:opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/header:opacity-100">
        <GroupEditButtons
          groupId={groupId}
          locked={locked}
          isEmpty={isEmpty}
          pending={pending}
          createCategory={createCategory}
          onRename={onRename}
          onDelete={() => {
            if (window.confirm(t("deleteConfirm", { group: groupName }))) onDelete();
          }}
        />
        <GroupAutoAssignPopover groupId={groupId} groupName={groupName} month={month} currency={currency} />
      </span>
      <GroupNeeded needed={needed} currency={currency} />
    </>
  );
}

/** The amount a group's targets still need this month; nothing when fully funded. */
function GroupNeeded({ needed, currency }: { needed: number; currency: string }) {
  const t = useTranslations("budget.group");
  if (needed <= 0) return null;
  return (
    <span className="ms-auto whitespace-nowrap text-small font-medium text-target-underfunded-fg">
      {t("needed", { amount: formatMilliunitsLtr(needed, currency) })}
    </span>
  );
}

function GroupEditButtons({
  groupId,
  locked,
  isEmpty,
  pending,
  createCategory,
  onRename,
  onDelete,
}: {
  groupId: string;
  locked: boolean;
  isEmpty: boolean;
  pending: boolean;
  createCategory: (formData: FormData) => Promise<void>;
  onRename: () => void;
  onDelete: () => void;
}) {
  const t = useTranslations("budget.group");
  if (locked) {
    return (
      <span title={t("locked")} className="text-neutral-400 normal-case tracking-normal">
        <Icon name="lock" label={t("locked")} />
      </span>
    );
  }
  return (
    <>
      <button
        type="button"
        onClick={onRename}
        title={t("rename")}
        className="rounded-sm p-1 text-neutral-400 normal-case tracking-normal hover:bg-neutral-200 hover:text-neutral-600"
      >
        <Icon name="edit" label={t("rename")} />
      </button>
      <AddCategoryPopover categoryGroupId={groupId} createCategory={createCategory} />
      {isEmpty && (
        <button
          type="button"
          onClick={onDelete}
          disabled={pending}
          title={t("delete")}
          className="rounded-sm p-1 text-neutral-400 normal-case tracking-normal hover:bg-danger/10 hover:text-danger disabled:opacity-50"
        >
          <Icon name="delete" label={t("delete")} />
        </button>
      )}
    </>
  );
}

/** Hide, or Unhide for a hidden category a quick filter is showing. */
function HideToggleButton({ hidden, disabled, onClick }: { hidden: boolean; disabled: boolean; onClick: () => void }) {
  const t = useTranslations("budget.category");
  const label = hidden ? t("unhide") : t("hide");
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={label}
      className="shrink-0 rounded-sm p-1 text-neutral-400 hover:bg-neutral-200 hover:text-neutral-600 disabled:opacity-50"
    >
      <Icon name={hidden ? "visibility" : "visibility_off"} label={label} />
    </button>
  );
}
