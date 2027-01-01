/**
 * Which groups a person has folded away, kept in this browser (#409, #410):
 * category groups on the budget page and account groups in the sidebar.
 * Stored as a JSON list of ids per scope; a missing, broken or unreadable
 * entry reads as nothing folded.
 */
export type CollapseScope = "categoryGroups" | "accountGroups";

const KEY_PREFIX = "budget-app:collapsed:";

type Storage = Pick<globalThis.Storage, "getItem" | "setItem">;

export function readCollapsed(storage: Storage | undefined, scope: CollapseScope): Set<string> {
  try {
    const raw = storage?.getItem(KEY_PREFIX + scope);
    const ids: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : []);
  } catch {
    return new Set();
  }
}

/** Folds or unfolds one group and saves the list; returns the new set. */
export function writeCollapsed(
  storage: Storage | undefined,
  scope: CollapseScope,
  id: string,
  collapsed: boolean,
): Set<string> {
  const ids = readCollapsed(storage, scope);
  if (collapsed) ids.add(id);
  else ids.delete(id);
  try {
    storage?.setItem(KEY_PREFIX + scope, JSON.stringify([...ids]));
  } catch {
    // Storage full or blocked: the fold still applies for this visit.
  }
  return ids;
}
