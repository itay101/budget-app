"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { AddCategoryPopover } from "@/components/AddCategoryPopover";
import { GroupAutoAssignPopover } from "@/components/GroupAutoAssignPopover";
import { Icon } from "@/components/Icon";
import { CollapseToggle } from "@/components/CollapseToggle";
import { useCollapsed } from "@/components/useCollapsed";
import { BudgetCategoryRow } from "@/components/BudgetCategoryRow";
import { CategoryEditButton } from "@/components/CategoryEditButton";
import {
  RowEditPopover,
  dragHandleClass,
  HandleSpacer,
  showOnHeaderHover,
  showOnRowHover,
  type RowMoves,
} from "@/components/RowEditPopover";
import type { TargetActions } from "@/components/TargetEditor";
import { useServerAction } from "@/components/useServerAction";
import { formatMilliunitsLtr } from "@/lib/money";
import { beforeIdForStep } from "@/lib/reorder";
import { CATEGORY_DRAG_TYPE, GROUP_DRAG_TYPE, isGroupDrag, useSectionDrop } from "@/components/useSectionDrop";
import { totalNeeded } from "@/lib/targetDisplay";
import type { BudgetCategoryRow as CategoryRow } from "@/lib/budget";

type CategoryOption = { id: string; name: string; available: number };
type GroupOption = { id: string; name: string; categories: CategoryOption[] };

/** Up and down moves for `id` in `ids`, each only when it can go that way. */
function stepMoves(ids: string[], id: string, move: (beforeId: string | null) => void): RowMoves {
  const up = beforeIdForStep(ids, id, -1);
  const down = beforeIdForStep(ids, id, 1);
  return {
    up: up === undefined ? undefined : () => move(up),
    down: down === undefined ? undefined : () => move(down),
  };
}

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
 * The group itself drags by the handle in its header (#299): dropping it
 * on another group's top half puts it before that group, on its bottom
 * half after it (`moveCategoryGroup`). The handles and the edit pencils
 * show on mouse over, like the sidebar's accounts; each pencil opens a
 * small edit box (rename, Move up and Move down, and hide or delete),
 * which is also the keyboard's and touch screen's way to reorder.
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
  moveCategoryGroup,
  groupIds,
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
  moveCategoryGroup: (formData: FormData) => Promise<void>;
  /** Every group the table shows, in order, for moving this one. */
  groupIds: string[];
  setBudgeted: (formData: FormData) => Promise<void>;
  setCategoryHidden: (formData: FormData) => Promise<void>;
  transferAvailable: (formData: FormData) => Promise<void>;
  targetActions: TargetActions;
  categoryOptions: GroupOption[];
}) {
  const needed = totalNeeded(categories);
  const [dragOverId, setDragOverId] = useState<string | null>(null);

  const moveAction = useServerAction(moveCategory);
  const moveGroupAction = useServerAction(moveCategoryGroup);
  const deleteGroupAction = useServerAction(deleteCategoryGroup);
  const renameGroupAction = useServerAction(renameCategoryGroup);

  const pending =
    moveAction.pending ||
    moveGroupAction.pending ||
    deleteGroupAction.pending ||
    renameGroupAction.pending;
  // A rename's error shows in the group's edit box instead.
  const error = moveAction.error || moveGroupAction.error || deleteGroupAction.error;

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

  function moveGroup(categoryGroupId: string, beforeCategoryGroupId: string | null) {
    moveGroupAction
      .run({ categoryGroupId, beforeCategoryGroupId: beforeCategoryGroupId ?? undefined })
      .catch(() => {
        // error is surfaced via moveGroupAction.error
      });
  }

  /** Called once the user has confirmed in GroupEditButton. */
  function handleDeleteGroup() {
    deleteGroupAction.run({ categoryGroupId: groupId }).catch(() => {
      // error is surfaced via deleteGroupAction.error
    });
  }

  const drop = useSectionDrop({
    groupId,
    nextGroupId: groupIds[groupIds.indexOf(groupId) + 1] ?? null,
    onCategory: (categoryId) => move(categoryId, null),
    onGroup: moveGroup,
  });
  const movableCategoryIds = categories.filter((c) => !c.payment).map((c) => c.id);

  function categoryNameCell(category: CategoryRow) {
    return (
      <CategoryNameDisplay category={category}>
        <CategoryEditButton
          category={category}
          renameCategory={renameCategory}
          setCategoryHidden={setCategoryHidden}
          moves={
            category.payment
              ? undefined
              : stepMoves(movableCategoryIds, category.id, (before) => move(category.id, before))
          }
        />
      </CategoryNameDisplay>
    );
  }

  const heading = (
    <GroupHeading
      groupId={groupId}
      groupName={groupName}
      locked={locked}
      month={month}
      currency={currency}
      createCategory={createCategory}
      editButton={
        !locked && (
          <GroupEditButton
            groupName={groupName}
            isEmpty={isEmpty}
            pending={pending}
            error={renameGroupAction.error}
            onRename={(name) => renameGroupAction.run({ categoryGroupId: groupId, name })}
            onDelete={handleDeleteGroup}
            moves={stepMoves(groupIds, groupId, (before) => moveGroup(groupId, before))}
          />
        )
      }
    />
  );

  return (
    <div {...drop.handlers} className={drop.className}>
      {error && (
        <p className="bg-danger/10 px-200 py-1 text-small text-danger">
          {error}
        </p>
      )}
      <CollapsibleGroup
        groupId={groupId}
        groupName={groupName}
        needed={needed}
        currency={currency}
        heading={heading}
      >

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
          {...rowDropHandlers(category.id, setDragOverId, move)}
          className={"group/row " + (dragOverId === category.id ? "border-t-2 border-t-brand-700" : "")}
          nameCell={categoryNameCell(category)}
        />
      ))}
      </CollapsibleGroup>
    </div>
  );
}

/** Dragging a category onto a row: highlight it, then move the dragged one above it. */
function rowDropHandlers(
  categoryId: string,
  setDragOverId: React.Dispatch<React.SetStateAction<string | null>>,
  move: (categoryId: string, beforeCategoryId: string | null) => void,
) {
  return {
    onDragOver: (e: React.DragEvent) => {
      // A dragged group is the section's to place.
      if (isGroupDrag(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      setDragOverId(categoryId);
    },
    onDragLeave: () => setDragOverId((id) => (id === categoryId ? null : id)),
    onDrop: (e: React.DragEvent) => {
      if (isGroupDrag(e)) return;
      e.preventDefault();
      e.stopPropagation();
      setDragOverId(null);
      const draggedId = e.dataTransfer.getData(CATEGORY_DRAG_TYPE);
      if (!draggedId || draggedId === categoryId) return;
      move(draggedId, categoryId);
    },
  };
}

/**
 * The group's header row, with the fold chevron (#409), its heading and what
 * it still needs, over its category rows. Folded, like in YNAB, only the
 * header shows; the choice is remembered in this browser.
 */
function CollapsibleGroup({
  groupId,
  groupName,
  needed,
  currency,
  heading,
  children,
}: {
  groupId: string;
  groupName: string;
  needed: number;
  currency: string;
  heading: React.ReactNode;
  children: React.ReactNode;
}) {
  const t = useTranslations("budget.group");
  const [collapsed, onToggle] = useCollapsed("categoryGroups", groupId);
  return (
    <>
      <div className="group/header flex items-center gap-2 border-b border-neutral-200 bg-neutral-50 px-200 py-2 text-body font-semibold text-neutral-800">
        <CollapseToggle
          collapsed={collapsed}
          onToggle={onToggle}
          label={t(collapsed ? "expand" : "collapse", { group: groupName })}
        />
        {heading}
        <GroupNeeded needed={needed} currency={currency} />
      </div>
      {!collapsed && children}
    </>
  );
}

/** A category's name in its row, with the drag handle (not for payment
 * categories, which follow their accounts), a hidden marker, and the
 * edit pencil passed as `children`. */
function CategoryNameDisplay({ category, children }: { category: CategoryRow; children: React.ReactNode }) {
  const t = useTranslations("budget.category");
  return (
    <div className="order-1 flex min-w-0 items-center gap-1.5 text-neutral-800 sm:order-none sm:col-span-1">
      {category.payment ? (
        <HandleSpacer />
      ) : (
        <span
          draggable
          onDragStart={(e) => {
            e.dataTransfer.setData(CATEGORY_DRAG_TYPE, category.id);
            e.dataTransfer.effectAllowed = "move";
          }}
          title={t("drag")}
          className={dragHandleClass(showOnRowHover)}
        >
          <Icon name="drag_indicator" label={t("drag")} />
        </span>
      )}
      <span className="truncate">
        <bdi>{category.name}</bdi>
      </span>
      {category.hidden && (
        <span title={t("hidden")} className="shrink-0 text-neutral-500">
          <Icon name="visibility_off" label={t("hidden")} />
        </span>
      )}
      {children}
    </div>
  );
}

/** The group's drag handle, name and buttons. A locked group is Credit
 * Card Payments: it follows its accounts, so it can't be renamed, moved,
 * added to, or deleted, and shows a lock in place of its pencil. */
function GroupHeading({
  groupId,
  groupName,
  locked,
  month,
  currency,
  createCategory,
  editButton,
}: {
  groupId: string;
  groupName: string;
  locked: boolean;
  month: string;
  currency: string;
  createCategory: (formData: FormData) => Promise<void>;
  editButton: React.ReactNode;
}) {
  const t = useTranslations("budget.group");
  return (
    <>
      {locked ? (
        <HandleSpacer />
      ) : (
        <span
          draggable
          onDragStart={(e) => {
            e.dataTransfer.setData(GROUP_DRAG_TYPE, groupId);
            e.dataTransfer.effectAllowed = "move";
          }}
          title={t("drag")}
          className={dragHandleClass(showOnHeaderHover) + " font-normal"}
        >
          <Icon name="drag_indicator" label={t("drag")} />
        </span>
      )}
      <span>
        <bdi>{groupName}</bdi>
      </span>
      {locked ? (
        <span title={t("locked")} className="text-small font-normal text-neutral-500">
          <Icon name="lock" label={t("locked")} />
        </span>
      ) : (
        editButton
      )}
      {/* Adding a category and Auto-Assign fade in on hover or focus where
          there's a mouse (Mint redesign, #292); on touch screens they
          always show. */}
      <span className="flex items-center gap-0.5 text-small font-normal transition-opacity focus-within:opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/header:opacity-100">
        {!locked && <AddCategoryPopover categoryGroupId={groupId} createCategory={createCategory} />}
        <GroupAutoAssignPopover groupId={groupId} groupName={groupName} month={month} currency={currency} />
      </span>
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

/** The group's pencil and edit box: rename, Move up and Move down, and
 * Delete for an empty group (after a confirm). */
function GroupEditButton({
  groupName,
  isEmpty,
  pending,
  error,
  onRename,
  onDelete,
  moves,
}: {
  groupName: string;
  isEmpty: boolean;
  pending: boolean;
  error: string | null | undefined;
  onRename: (name: string) => Promise<void>;
  onDelete: () => void;
  moves: RowMoves;
}) {
  const t = useTranslations("budget.group");
  return (
    <RowEditPopover
      triggerLabel={t("edit")}
      triggerClassName={showOnHeaderHover}
      title={t("edit")}
      nameLabel={t("nameLabel")}
      name={groupName}
      pending={pending}
      error={error}
      onRename={onRename}
      moves={moves}
      footer={(close) =>
        isEmpty ? (
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              close();
              if (window.confirm(t("deleteConfirm", { group: groupName }))) onDelete();
            }}
            className="ms-auto rounded-sm px-2 py-1 text-small text-danger hover:bg-danger/10 disabled:opacity-50"
          >
            {t("deleteGroup")}
          </button>
        ) : (
          <p className="text-small text-neutral-500">{t("deleteHint")}</p>
        )
      }
    />
  );
}
