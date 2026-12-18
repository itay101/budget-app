"use client";

import { useEffect, useRef } from "react";

/**
 * Closes the Reflect filter bar's open panels (native <details>) on a
 * click outside them or on Escape, so they behave like popovers. Without
 * JavaScript the panels still open and close from their chips.
 */
export function CloseFilterPanels() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const openPanels = () => Array.from(form.querySelectorAll<HTMLDetailsElement>("details[open]"));
    const onPointerDown = (event: PointerEvent) => {
      for (const panel of openPanels()) {
        if (!panel.contains(event.target as Node)) panel.open = false;
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const panels = openPanels();
      for (const panel of panels) panel.open = false;
      panels[0]?.querySelector("summary")?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);
  return <span ref={ref} hidden />;
}
