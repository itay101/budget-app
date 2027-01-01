"use client";

import { useSyncExternalStore } from "react";
import { readCollapsed, writeCollapsed, type CollapseScope } from "@/lib/collapsedGroups";

const CHANGE_EVENT = "budget-app:collapsed-change";

function browserStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/**
 * Whether one group is folded, remembered in this browser (#409, #410). It
 * reads as open on the server and on first paint, then picks up the saved
 * state; another tab folding the same group follows along.
 */
export function useCollapsed(scope: CollapseScope, id: string): [boolean, () => void] {
  const collapsed = useSyncExternalStore(
    subscribe,
    () => readCollapsed(browserStorage(), scope).has(id),
    () => false,
  );
  const toggle = () => {
    writeCollapsed(browserStorage(), scope, id, !collapsed);
    window.dispatchEvent(new Event(CHANGE_EVENT));
  };
  return [collapsed, toggle];
}
