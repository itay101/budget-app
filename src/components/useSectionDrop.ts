"use client";

import { useState } from "react";
import { dropBeforeId, dropEdge, type DropEdge } from "@/lib/reorder";

// dataTransfer MIME types for a dragged category's and a dragged category
// group's id. Every group renders its own section, and a drag started in
// one has to be readable by the onDrop of any other.
export const CATEGORY_DRAG_TYPE = "application/x-category-id";
export const GROUP_DRAG_TYPE = "application/x-category-group-id";

/** Whether a drag carries a category group rather than a category. */
export function isGroupDrag(e: React.DragEvent) {
  return e.dataTransfer.types.includes(GROUP_DRAG_TYPE);
}

/**
 * A category group section as a drop target (#299). A dragged category
 * dropped on the section's empty space goes to the end of the group
 * (`onCategory`); a dragged group goes before this one when dropped on
 * its top half and after it on its bottom half (`onGroup`). Returns the
 * section's drag handlers and the class that shows where it would land.
 */
export function useSectionDrop({
  groupId,
  nextGroupId,
  onCategory,
  onGroup,
}: {
  groupId: string;
  nextGroupId: string | null;
  onCategory: (categoryId: string) => void;
  onGroup: (categoryGroupId: string, beforeCategoryGroupId: string | null) => void;
}) {
  const [categoryOver, setCategoryOver] = useState(false);
  const [edge, setEdge] = useState<DropEdge | null>(null);

  function clear() {
    setCategoryOver(false);
    setEdge(null);
  }

  const handlers = {
    onDragOver(e: React.DragEvent<HTMLElement>) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      if (isGroupDrag(e)) setEdge(dropEdge(e.clientY, e.currentTarget.getBoundingClientRect()));
      else setCategoryOver(true);
    },
    onDragLeave(e: React.DragEvent<HTMLElement>) {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) clear();
    },
    onDrop(e: React.DragEvent<HTMLElement>) {
      e.preventDefault();
      clear();
      const draggedGroupId = e.dataTransfer.getData(GROUP_DRAG_TYPE);
      if (draggedGroupId) {
        if (draggedGroupId !== groupId) onGroup(draggedGroupId, dropBeforeId(edge ?? "before", groupId, nextGroupId));
        return;
      }
      const draggedId = e.dataTransfer.getData(CATEGORY_DRAG_TYPE);
      if (draggedId) onCategory(draggedId);
    },
  };

  return { handlers, className: sectionDropClass(edge, categoryOver) };
}

/** A line where a dragged group would land, or a tint for a category. */
function sectionDropClass(edge: DropEdge | null, categoryOver: boolean): string | undefined {
  if (edge === "before") return "border-t-2 border-t-brand-700";
  if (edge === "after") return "border-b-2 border-b-brand-700";
  return categoryOver ? "bg-brand-700/5" : undefined;
}
