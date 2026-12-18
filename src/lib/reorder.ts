/**
 * Ordering helpers for dragging and moving rows (categories, category
 * groups) on the budget page (#299). Rows are ordered by a list of ids;
 * a move is "put this id just before that one, or at the end".
 */

/**
 * `ids` with `movedId` placed immediately before `beforeId`, or at the end
 * when `beforeId` is null or isn't in the list. `movedId` doesn't have to
 * be in `ids` already (a category dropped in from another group).
 */
export function reorderIds(ids: readonly string[], movedId: string, beforeId: string | null): string[] {
  const rest = ids.filter((id) => id !== movedId);
  const at = beforeId === null ? -1 : rest.indexOf(beforeId);
  if (at === -1) return [...rest, movedId];
  return [...rest.slice(0, at), movedId, ...rest.slice(at)];
}

/**
 * The `beforeId` that moves `id` one place up (`step` -1) or down (+1) in
 * `ids`: null means "to the end". Undefined when it can't move that way,
 * because it's already first or last, or isn't in the list.
 */
export function beforeIdForStep(ids: readonly string[], id: string, step: -1 | 1): string | null | undefined {
  const index = ids.indexOf(id);
  if (index === -1) return undefined;
  if (step === -1) return index === 0 ? undefined : ids[index - 1];
  if (index === ids.length - 1) return undefined;
  return ids[index + 2] ?? null;
}

/** Which half of a row the pointer is over, while dragging. */
export type DropEdge = "before" | "after";

/** "before" over the top half of `rect`, "after" over the bottom half. */
export function dropEdge(clientY: number, rect: { top: number; height: number }): DropEdge {
  return clientY < rect.top + rect.height / 2 ? "before" : "after";
}

/**
 * The `beforeId` for a row dropped on `targetId`'s `edge`: the target
 * itself for its top half, the row after it (or the end, null) for its
 * bottom half.
 */
export function dropBeforeId(edge: DropEdge, targetId: string, nextId: string | null): string | null {
  return edge === "before" ? targetId : nextId;
}
