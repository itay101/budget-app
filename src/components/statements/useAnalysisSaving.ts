"use client";

import { useEffect, useRef, useState } from "react";
import type { SavedAnalysis } from "@/lib/statementAnalysis";

export type SaveAnalysis = (input: { budgetId: string; analysis: SavedAnalysis }) => Promise<void>;

export type SaveStatus = "idle" | "saving" | "saved" | "failed";

/** How long the analysis has to stay unchanged before it's saved. */
const SAVE_DELAY_MS = 800;

/**
 * Saves the analysis to the Budget (ADR 0032) a moment after it last
 * changed, and only when it differs from what was last saved (or loaded).
 * Null means there's nothing to save yet: the tool is before the spending
 * step, or the user just started over.
 */
export function useAnalysisSaving(
  budgetId: string,
  analysis: SavedAnalysis | null,
  loaded: SavedAnalysis | null,
  save: SaveAnalysis,
): SaveStatus {
  const [status, setStatus] = useState<SaveStatus>("idle");
  const lastSaved = useRef(loaded ? JSON.stringify(loaded) : "");
  const json = analysis ? JSON.stringify(analysis) : "";

  useEffect(() => {
    if (!analysis || json === lastSaved.current) return;
    const timer = setTimeout(() => {
      setStatus("saving");
      save({ budgetId, analysis })
        .then(() => {
          lastSaved.current = json;
          setStatus("saved");
        })
        .catch(() => setStatus("failed"));
    }, SAVE_DELAY_MS);
    return () => clearTimeout(timer);
    // `analysis` is compared by its JSON, so a new object with the same content doesn't save again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [json, budgetId, save]);

  return status;
}
