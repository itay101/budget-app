"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { guessHeaderRowIndex } from "@/lib/importParsing";
import { canSkipMapping, detectionToMapping, type ColumnDetection, type RawColumnDetection } from "@/lib/importColumnDetection";
import type { StatementRow } from "@/lib/statementCards";
import { heuristicMapping, readStatementRows, type ReadingSettings } from "@/lib/statementReading";
import { StatementSteps, type StepName } from "./StatementSteps";
import { StatementDetectingStep, StatementUploadStep } from "./StatementUploadStep";
import { StatementMappingStep, type MappingNote } from "./StatementMappingStep";
import { StatementCardsStep, type OpenedCards } from "./StatementCardsStep";
import { StatementDoneStep } from "./StatementDoneStep";
import { detectWithTimeout, loadStatementFile } from "./statementFile";

type Stage =
  | { step: "upload"; error: string | null }
  | { step: "detecting"; fileName: string; table: string[][] }
  | { step: "mapping"; fileName: string; table: string[][]; settings: ReadingSettings; note: MappingNote }
  | { step: "cards"; rows: StatementRow[] }
  | { step: "done"; result: OpenedCards };

const STEP_STRIP: Record<Stage["step"], StepName> = {
  upload: "upload",
  detecting: "upload",
  mapping: "upload",
  cards: "cards",
  done: "done",
};

function guessedSettings(table: string[][]): ReadingSettings {
  const headerRowIndex = guessHeaderRowIndex(table);
  return { headerRowIndex, mapping: heuristicMapping(table[headerRowIndex] ?? []), dateOrder: "auto" };
}

function detectedSettings(detection: ColumnDetection): ReadingSettings {
  return {
    headerRowIndex: detection.headerRowIndex,
    mapping: detectionToMapping(detection),
    dateOrder: detection.dateOrder ?? "auto",
  };
}

/**
 * The Statement Tool (#342, plan #336): upload the bank account's
 * statement, confirm the cards it paid, open them. The file is parsed here
 * in the browser and never sent; only column detection's masked sample
 * leaves it, when detection is on (docs/adr/0028).
 */
export function StatementTool({
  budgetId,
  currency,
  locale,
  accountNames,
  columnDetection,
  detectStatementColumns,
  openStatementCards,
}: {
  budgetId: string;
  currency: string;
  locale: string;
  accountNames: string[];
  columnDetection: boolean;
  detectStatementColumns: (input: { budgetId: string; sample: string[][] }) => Promise<RawColumnDetection | null>;
  openStatementCards: (formData: FormData) => Promise<OpenedCards>;
}) {
  const t = useTranslations("statements");
  const tFile = useTranslations("fileImport.fileErrors");
  const [stage, setStage] = useState<Stage>({ step: "upload", error: null });
  // Bumped whenever a pending detection should be ignored (a new file, a skip).
  const detectionRequest = useRef(0);

  const showMapping = (fileName: string, table: string[][], settings: ReadingSettings, note: MappingNote) =>
    setStage({ step: "mapping", fileName, table, settings, note });

  function finishReading(fileName: string, table: string[][], settings: ReadingSettings) {
    const rows = readStatementRows(table, settings);
    if (rows.length === 0) showMapping(fileName, table, settings, "noRows");
    else setStage({ step: "cards", rows });
  }

  async function handleFile(file: File) {
    const loaded = await loadStatementFile(file);
    if ("error" in loaded) {
      setStage({ step: "upload", error: loaded.error === "unreadable" ? t("upload.unreadable") : tFile(loaded.error) });
      return;
    }
    const requestId = ++detectionRequest.current;
    if (!columnDetection) {
      showMapping(file.name, loaded.table, guessedSettings(loaded.table), null);
      return;
    }
    setStage({ step: "detecting", fileName: file.name, table: loaded.table });
    const detection = await detectWithTimeout(loaded.table, (sample) => detectStatementColumns({ budgetId, sample }));
    if (requestId === detectionRequest.current) applyDetection(file.name, loaded.table, detection);
  }

  function applyDetection(fileName: string, table: string[][], detection: ColumnDetection | null) {
    if (!detection) showMapping(fileName, table, guessedSettings(table), "detectionFailed");
    else if (canSkipMapping(detection, table)) finishReading(fileName, table, detectedSettings(detection));
    else showMapping(fileName, table, detectedSettings(detection), null);
  }

  function startOver() {
    detectionRequest.current++;
    setStage({ step: "upload", error: null });
  }

  return (
    <div className="max-w-2xl space-y-300 rounded-lg border border-neutral-200 bg-neutral-0 p-300">
      <StatementSteps current={STEP_STRIP[stage.step]} />
      {stage.step === "upload" && <StatementUploadStep error={stage.error} onFile={(file) => void handleFile(file)} />}
      {stage.step === "detecting" && (
        <StatementDetectingStep
          fileName={stage.fileName}
          onSkip={() => {
            detectionRequest.current++;
            showMapping(stage.fileName, stage.table, guessedSettings(stage.table), null);
          }}
        />
      )}
      {stage.step === "mapping" && (
        <StatementMappingStep
          key={`${stage.note}:${stage.settings.headerRowIndex}`}
          fileName={stage.fileName}
          table={stage.table}
          initial={stage.settings}
          note={stage.note}
          onContinue={(settings) => finishReading(stage.fileName, stage.table, settings)}
          onBack={startOver}
        />
      )}
      {stage.step === "cards" && (
        <StatementCardsStep
          budgetId={budgetId}
          rows={stage.rows}
          locale={locale}
          currency={currency}
          accountNames={accountNames}
          openStatementCards={openStatementCards}
          onOpened={(result) => setStage({ step: "done", result })}
          onBack={startOver}
        />
      )}
      {stage.step === "done" && <StatementDoneStep result={stage.result} />}
    </div>
  );
}
