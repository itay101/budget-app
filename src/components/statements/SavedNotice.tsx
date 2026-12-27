"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { SaveStatus } from "./useAnalysisSaving";
import { primaryButtonClass, quietButtonClass } from "./styles";

export type ClearAnalysis = (input: { budgetId: string }) => Promise<void>;

/** Start over: removes the saved analysis (ADR 0032), then calls `onCleared`. */
function useStartOver(budgetId: string, clearStatementAnalysis: ClearAnalysis, onCleared: () => void) {
  const [clearing, setClearing] = useState(false);
  const [failed, setFailed] = useState(false);
  async function startOver() {
    setClearing(true);
    setFailed(false);
    try {
      await clearStatementAnalysis({ budgetId });
      onCleared();
    } catch {
      setFailed(true);
    } finally {
      setClearing(false);
    }
  }
  return { clearing, failed, startOver };
}

const boxClass = "flex flex-wrap items-center justify-between gap-2 rounded-lg bg-neutral-100 px-200 py-1.5";

/**
 * Where saving the analysis stands (ADR 0032), what's kept, and Start over,
 * which removes the saved analysis and goes back to the bank statement.
 */
export function SavedNotice({ budgetId, resumed, status, clearStatementAnalysis, onCleared }: {
  budgetId: string;
  /** The analysis was picked up from an earlier visit. */
  resumed: boolean;
  status: SaveStatus;
  clearStatementAnalysis: ClearAnalysis;
  onCleared: () => void;
}) {
  const t = useTranslations("statements.saved");
  const { clearing, failed, startOver } = useStartOver(budgetId, clearStatementAnalysis, onCleared);
  const line = resumed && status === "idle" ? "resumed" : status;
  return (
    <div data-testid="saved-analysis" className={boxClass}>
      <div className="min-w-0">
        <p role="status" className="text-small text-neutral-800">
          {t(line)}
        </p>
        <p className="text-small text-neutral-600">{failed ? t("clearFailed") : t("what")}</p>
      </div>
      <button type="button" disabled={clearing} onClick={() => void startOver()} className={quietButtonClass}>
        {t("startOver")}
      </button>
    </div>
  );
}

/**
 * On the bank statement step, when the Budget has a saved analysis: pick it
 * up, or start over (which removes it). Uploading a new statement instead
 * replaces it once the new spending is worked out.
 */
export function ResumeOffer({ budgetId, savedOn, clearStatementAnalysis, onResume, onCleared }: {
  budgetId: string;
  /** When it was last saved, already formatted. */
  savedOn: string;
  clearStatementAnalysis: ClearAnalysis;
  onResume: () => void;
  onCleared: () => void;
}) {
  const t = useTranslations("statements.saved");
  const { clearing, failed, startOver } = useStartOver(budgetId, clearStatementAnalysis, onCleared);
  return (
    <div data-testid="resume-analysis" className={boxClass}>
      <div className="min-w-0">
        <p className="text-small font-medium text-neutral-800">{t("offer", { date: savedOn })}</p>
        <p className="text-small text-neutral-600">{failed ? t("clearFailed") : t("offerHelp")}</p>
      </div>
      <div className="flex gap-2">
        <button type="button" disabled={clearing} onClick={() => void startOver()} className={quietButtonClass}>
          {t("startOver")}
        </button>
        <button type="button" onClick={onResume} className={primaryButtonClass}>
          {t("pickUp")}
        </button>
      </div>
    </div>
  );
}
