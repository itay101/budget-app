"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { guessHeaderRowIndex } from "@/lib/importParsing";
import { canSkipMapping, detectionToMapping, type ColumnDetection, type RawColumnDetection } from "@/lib/importColumnDetection";
import type { StatementRow } from "@/lib/statementCards";
import { heuristicMapping, readStatementRows, type ReadingSettings } from "@/lib/statementReading";
import { statementAccount, type StatementAccount } from "@/lib/statementBank";
import { StatementDetectingStep, StatementUploadStep } from "./StatementUploadStep";
import { StatementMappingStep, type MappingNote } from "./StatementMappingStep";
import { detectWithTimeout, loadStatementFile } from "./statementFile";

type ReaderStage =
  | { step: "upload"; error: string | null }
  | { step: "detecting"; fileName: string; table: string[][] }
  | { step: "mapping"; fileName: string; table: string[][]; settings: ReadingSettings; note: MappingNote };

export type DetectColumns = (input: { budgetId: string; sample: string[][] }) => Promise<RawColumnDetection | null>;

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
 * Reading one statement file in the browser (docs/adr/0028): choose it,
 * detect its columns on the masked sample when detection is on, map them
 * when detection isn't sure, and hand back the rows that parse. Used for the
 * bank statement (#342) and for each card's statement (#343).
 */
export function StatementFileReader({
  budgetId,
  intro,
  fileLabel,
  continueLabel,
  flipSign = false,
  columnDetection,
  detectStatementColumns,
  onRows,
  onCancel,
}: {
  budgetId: string;
  intro: string;
  fileLabel: string;
  /** The mapping step's button. */
  continueLabel: string;
  flipSign?: boolean;
  columnDetection: boolean;
  detectStatementColumns: DetectColumns;
  /** The rows that parse, the file's name, and what the file says about its account (#381). */
  onRows: (rows: StatementRow[], fileName: string, account: StatementAccount) => void;
  onCancel?: () => void;
}) {
  const t = useTranslations("statements");
  const tFile = useTranslations("fileImport.fileErrors");
  const [stage, setStage] = useState<ReaderStage>({ step: "upload", error: null });
  // Bumped whenever a pending detection should be ignored (a new file, a skip).
  const detectionRequest = useRef(0);

  const showMapping = (fileName: string, table: string[][], settings: ReadingSettings, note: MappingNote) =>
    setStage({ step: "mapping", fileName, table, settings, note });

  function finishReading(fileName: string, table: string[][], settings: ReadingSettings) {
    const rows = readStatementRows(table, settings, flipSign);
    if (rows.length === 0) showMapping(fileName, table, settings, "noRows");
    else onRows(rows, fileName, statementAccount(fileName, table.slice(0, settings.headerRowIndex)));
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

  if (stage.step === "detecting") {
    return (
      <StatementDetectingStep
        fileName={stage.fileName}
        onSkip={() => {
          detectionRequest.current++;
          showMapping(stage.fileName, stage.table, guessedSettings(stage.table), null);
        }}
      />
    );
  }
  if (stage.step === "mapping") {
    return (
      <StatementMappingStep
        key={`${stage.note}:${stage.settings.headerRowIndex}`}
        fileName={stage.fileName}
        table={stage.table}
        initial={stage.settings}
        note={stage.note}
        continueLabel={continueLabel}
        onContinue={(settings) => finishReading(stage.fileName, stage.table, settings)}
        onBack={startOver}
      />
    );
  }
  return (
    <div className="space-y-2">
      <StatementUploadStep intro={intro} fileLabel={fileLabel} error={stage.error} onFile={(file) => void handleFile(file)} />
      {onCancel && (
        <button type="button" onClick={onCancel} className="text-small text-neutral-600 hover:underline">
          {t("cancel")}
        </button>
      )}
    </div>
  );
}
