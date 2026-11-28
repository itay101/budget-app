import { useEffect } from "react";

/**
 * Calls `onEscape` when Escape is pressed anywhere on the page, for a
 * modal dialog. Pass `enabled: false` while a request is pending, so the
 * dialog can't close mid-save.
 */
export function useEscapeKey(onEscape: () => void, enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onEscape();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onEscape, enabled]);
}
