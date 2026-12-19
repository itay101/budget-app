"use client";

import { useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { ImportFileReadError, readImportFile } from "@/lib/spreadsheet";
import {
  guessColumn,
  guessHeaderRowIndex,
  HEADER_HINTS,
  type DateOrder,
} from "@/lib/importParsing";
import {
  buildImportPreview,
  type ColumnMapping,
  type PreviewRow,
} from "@/lib/importPreview";
import { formatMilliunits, numberToMilliunits } from "@/lib/money";
import { Icon } from "@/components/Icon";
import { ImportFileError, useImportFileError } from "@/components/ImportFailureReport";
import type { ImportRow } from "@/app/(app)/accounts/actions";
import { isDebtAccountType, type AccountType } from "@/lib/accountTypes";
import {
  loadImportMapping,
  saveImportMapping,
} from "@/lib/importMappingPreferences";
import {
  DETECTION_TIMEOUT_MS,
  buildDetectionSample,
  canSkipMapping,
  detectionToMapping,
  normalizeDetection,
  type ColumnDetection,
} from "@/lib/importColumnDetection";
import { detectImportColumns } from "@/app/(app)/accounts/importColumnDetectionActions";
import {
  DetectedMappingNote,
  DetectedPreviewBanner,
  DetectingStep,
  type AutoDetected,
} from "@/components/ImportColumnDetection";

type Step = "select" | "detecting" | "mapping" | "preview";
type Mapping = ColumnMapping;

// The date format choices, in button order (fileImport.mapping.dateOrders).
const DATE_ORDER_CHOICES = ["auto", "DMY", "MDY"] as const;

// <select> sentinel for "no column chosen" - "" is already the header-index
// string for column 0, so it can't double as "none".
const NONE = "__none__";

// The server action gives up after DETECTION_TIMEOUT_MS; this covers the
// round trip on top of that, so a stuck request can't hold the modal.
const CLIENT_DETECTION_TIMEOUT_MS = DETECTION_TIMEOUT_MS + 2000;

/**
 * File Import (#35): a three-step modal (choose file → map columns →
 * preview/confirm) opened from the "File Import" button next to Add
 * Transaction. Accepts CSV and Excel (.xlsx) for v1 - the issue notes
 * OFX/QFX/QIF as a possible follow-up, but those don't need the column
 * mapping step this modal is built around. Legacy binary .xls isn't
 * supported (see @/lib/spreadsheet) since the only npm-published parser
 * for it ships with unpatched vulnerabilities.
 *
 * Parsing and column mapping happen entirely client-side (no server round
 * trip needed to try out a mapping); duplicate detection needs the
 * account's existing transactions, so that's the one server call between
 * the mapping and preview steps. Nothing is written to the database until
 * the user reviews the preview and clicks Import.
 *
 * The mapping step's column choices, amount mode, and date format are
 * remembered per account (in localStorage, see
 * @/lib/importMappingPreferences) and pre-filled next time this account
 * is imported into, on top of the usual header-guessing heuristics.
 *
 * With no saved mapping for the account, an AI model first guesses the
 * header row, columns, amount mode and date format from a masked sample
 * of the file (#197, docs/adr/0014). A confident guess that parses
 * cleanly skips the mapping step entirely; anything less opens it
 * pre-filled with the guess. Either way the preview step can go back to
 * the mapping step to fix a mistake, and the result is saved as above.
 */
export function ImportTransactionsModal({
  accountId,
  accountType,
  columnDetection = false,
  currency,
  checkImportDuplicates,
  importTransactions,
  onClose,
}: {
  accountId: string;
  accountType?: AccountType;
  columnDetection?: boolean;
  currency: string;
  checkImportDuplicates: (formData: FormData) => Promise<boolean[]>;
  importTransactions: (formData: FormData) => Promise<void>;
  onClose: () => void;
}) {
  const [step, setStep] = useState<Step>("select");
  const [fileName, setFileName] = useState("");
  const fileError = useImportFileError(accountId);
  // The full parsed file, header row and all - which row is actually "the
  // header row" is a guess (see guessHeaderRowIndex) the user can correct,
  // so this is kept whole rather than immediately split into header/data.
  const [rawTable, setRawTable] = useState<string[][]>([]);
  const [headerRowIndex, setHeaderRowIndex] = useState(0);
  // Whether a slash date's first number is the month (MDY, US) or the day
  // (DMY, most of the world) - not decidable from a single cell, so this
  // defaults to auto-detecting it from the whole mapped Date column (see
  // detectDateOrder) rather than assuming US format like File Import
  // originally did. Independent of `mapping` (not reset when the header
  // row changes) since it isn't derived from the header row.
  const [dateOrder, setDateOrder] = useState<"auto" | DateOrder>("auto");
  // Every single-column amount is negated automatically for a debt-style
  // account (Credit Card or Line of Credit - see isDebtAccountType), no
  // user control - bank statement exports commonly report a "charge
  // amount" column as a plain positive number for a purchase, even though
  // a purchase on one of these accounts is an outflow (it increases what's
  // owed), the same "negative = outflow" convention every other amount in
  // this app already uses. Doesn't apply in split Inflow/Outflow mode:
  // those columns already carry explicit direction, so flipping there
  // would turn a refund into a charge instead of fixing anything.
  const flipSign = accountType !== undefined && isDebtAccountType(accountType);
  const [mapping, setMapping] = useState<Mapping>({
    date: null,
    payee: null,
    memo: null,
    amountMode: "single",
    amount: null,
    inflow: null,
    outflow: null,
  });
  // Whether the current mapping came from AI detection: "skipped" when it
  // went straight to the preview, "prefilled" when it opened the mapping
  // step with the guess. Drives the notes on those steps.
  const [autoDetected, setAutoDetected] = useState<AutoDetected>(null);
  // Bumped whenever a pending detection should be ignored (a new file, the
  // user skipping it, going back) - only the latest request may apply.
  const detectionRequest = useRef(0);
  const [rows, setRows] = useState<PreviewRow[]>([]);
  const [checkingDuplicates, setCheckingDuplicates] = useState(false);
  const [pending, startTransition] = useTransition();
  const t = useTranslations("fileImport");
  const tCommon = useTranslations("common");

  // Rows strictly before headerRowIndex are preamble/metadata (an account
  // name, a statement period) and are dropped entirely here - they never
  // reach the preview step at all, rather than showing up there as rows
  // that happen to fail to parse.
  const headers = rawTable[headerRowIndex] ?? [];
  const dataRows = rawTable.slice(headerRowIndex + 1);

  // Finds the header whose text matches `name` (case/whitespace
  // insensitive). A blank saved name never matches a blank header here -
  // that would just pair up two unrelated unlabeled columns.
  function findHeaderIndex(headerRow: string[], name: string | null | undefined) {
    const target = name?.trim().toLowerCase();
    if (!target) return null;
    const i = headerRow.findIndex((h) => h.trim().toLowerCase() === target);
    return i === -1 ? null : i;
  }

  // Re-derives the column mapping from whichever row is currently marked
  // as the header - called on file load (with the guessed index) and
  // whenever the user picks a different header row. Prefers this
  // account's last saved mapping (matched by header name, so it still
  // applies if a later export reorders or adds columns), falling back to
  // the header-guessing heuristics for anything the saved mapping doesn't
  // account for - a first import, or a column this file doesn't have.
  function applyHeaderRow(table: string[][], index: number) {
    setHeaderRowIndex(index);
    const headerRow = table[index] ?? [];
    const saved = loadImportMapping(accountId);
    const resolve = (savedName: string | null | undefined, hints: readonly string[]) =>
      findHeaderIndex(headerRow, savedName) ?? guessColumn(headerRow, hints);

    const inflow = resolve(saved?.inflow, HEADER_HINTS.inflow);
    const outflow = resolve(saved?.outflow, HEADER_HINTS.outflow);
    setMapping({
      date: resolve(saved?.date, HEADER_HINTS.date),
      payee: resolve(saved?.payee, HEADER_HINTS.payee),
      memo: resolve(saved?.memo, HEADER_HINTS.memo),
      amountMode: saved?.amountMode ?? (inflow !== null || outflow !== null ? "split" : "single"),
      amount: resolve(saved?.amount, HEADER_HINTS.amount),
      inflow,
      outflow,
    });
  }

  async function handleFile(file: File) {
    fileError.start(file);
    setFileName(file.name);
    let table: string[][];
    try {
      table = await readImportFile(file);
    } catch (err) {
      fileError.fail(file, err);
      return;
    }

    if (table.length < 2) {
      fileError.fail(
        file,
        new ImportFileReadError(
          "tooShort",
          "That file doesn't look like it has a header row and at least one transaction.",
        ),
      );
      return;
    }

    startMapping(table);
  }

  // Precedence: this account's saved mapping, then AI, then heuristics. A
  // saved mapping means no detection request at all - nothing is sent.
  async function startMapping(table: string[][]) {
    setRawTable(table);
    setAutoDetected(null);
    const requestId = ++detectionRequest.current;
    if (!columnDetection || loadImportMapping(accountId)) {
      openMappingWithHeuristics(table);
      return;
    }

    setDateOrder("auto");
    setStep("detecting");
    const detection = await detectColumns(table);
    if (requestId === detectionRequest.current) applyDetection(table, detection);
  }

  // Falls back to the heuristics when detection gave nothing usable.
  function applyDetection(table: string[][], detection: ColumnDetection | null) {
    if (!detection) {
      setAutoDetected("failed");
      openMappingWithHeuristics(table);
      return;
    }
    const detected = {
      table,
      headerRowIndex: detection.headerRowIndex,
      mapping: detectionToMapping(detection),
      dateOrder: detection.dateOrder ?? ("auto" as const),
    };
    setHeaderRowIndex(detected.headerRowIndex);
    setMapping(detected.mapping);
    setDateOrder(detected.dateOrder);
    if (canSkipMapping(detection, table)) {
      setAutoDetected("skipped");
      goToPreview(detected);
    } else {
      setAutoDetected("prefilled");
      setStep("mapping");
    }
  }

  // Also the path for a saved mapping, whose date format it restores.
  function openMappingWithHeuristics(table: string[][]) {
    setDateOrder(loadImportMapping(accountId)?.dateOrder ?? "auto");
    applyHeaderRow(table, guessHeaderRowIndex(table));
    setStep("mapping");
  }

  // Resolves null on any failure or after CLIENT_DETECTION_TIMEOUT_MS, so
  // detection can only ever delay the mapping step, never block it.
  async function detectColumns(table: string[][]): Promise<ColumnDetection | null> {
    const timeout = new Promise<null>((resolve) =>
      setTimeout(() => resolve(null), CLIENT_DETECTION_TIMEOUT_MS),
    );
    const request = detectImportColumns({ accountId, sample: buildDetectionSample(table) })
      .then((raw) => normalizeDetection(raw, table))
      .catch(() => null);
    return Promise.race([request, timeout]);
  }

  function skipDetection() {
    detectionRequest.current++;
    openMappingWithHeuristics(rawTable);
  }

  // Takes the table/mapping explicitly so a just-detected mapping can go
  // straight to the preview in the same handler, before React has applied
  // the state updates; defaults to the current state otherwise.
  function goToPreview(
    current: {
      table: string[][];
      headerRowIndex: number;
      mapping: Mapping;
      dateOrder: "auto" | DateOrder;
    } = { table: rawTable, headerRowIndex, mapping, dateOrder },
  ) {
    const headerRow = current.table[current.headerRowIndex] ?? [];
    // A blank/missing header is saved as null rather than "" - see
    // findHeaderIndex's matching rule above.
    const headerName = (index: number | null): string | null => {
      if (index === null) return null;
      const h = headerRow[index];
      return h && h.trim() ? h : null;
    };
    const { mapping, dateOrder } = current;
    saveImportMapping(accountId, {
      date: headerName(mapping.date),
      payee: headerName(mapping.payee),
      memo: headerName(mapping.memo),
      amountMode: mapping.amountMode,
      amount: headerName(mapping.amount),
      inflow: headerName(mapping.inflow),
      outflow: headerName(mapping.outflow),
      dateOrder,
    });

    const built = buildImportPreview({
      dataRows: current.table.slice(current.headerRowIndex + 1),
      mapping,
      dateOrder,
      flipSign,
    });
    setRows(built);
    setStep("preview");

    const valid = built.filter((r) => !r.error);
    if (valid.length === 0) return;

    const formData = new FormData();
    formData.set("accountId", accountId);
    formData.set(
      "rows",
      JSON.stringify(
        valid.map(
          (r): ImportRow => ({
            date: r.date,
            payeeName: r.payeeName,
            memo: r.memo,
            amount: r.amount,
          }),
        ),
      ),
    );

    setCheckingDuplicates(true);
    startTransition(async () => {
      const flags = await checkImportDuplicates(formData);
      setCheckingDuplicates(false);
      setRows((current) => {
        let flagIndex = 0;
        return current.map((r) => {
          if (r.error) return r;
          const duplicate = flags[flagIndex++] ?? false;
          return { ...r, duplicate, included: !duplicate };
        });
      });
    });
  }

  function toggleRow(rowIndex: number) {
    setRows((current) =>
      current.map((r) =>
        r.rowIndex === rowIndex ? { ...r, included: !r.included } : r,
      ),
    );
  }

  function toggleAll(included: boolean) {
    setRows((current) =>
      current.map((r) => (r.error ? r : { ...r, included })),
    );
  }

  function handleImport() {
    const toImport = rows.filter((r) => r.included && !r.error);
    if (toImport.length === 0) return;

    const formData = new FormData();
    formData.set("accountId", accountId);
    formData.set(
      "rows",
      JSON.stringify(
        toImport.map(
          (r): ImportRow => ({
            date: r.date,
            payeeName: r.payeeName,
            memo: r.memo,
            amount: r.amount,
          }),
        ),
      ),
    );

    startTransition(async () => {
      await importTransactions(formData);
      onClose();
    });
  }

  const errorCount = rows.filter((r) => r.error).length;
  const duplicateCount = rows.filter((r) => r.duplicate).length;
  const includedCount = rows.filter((r) => r.included && !r.error).length;

  const mappingValid =
    mapping.date !== null &&
    (mapping.amountMode === "single"
      ? mapping.amount !== null
      : mapping.inflow !== null || mapping.outflow !== null);

  function columnSelect(
    label: string,
    value: number | null,
    onChange: (value: number | null) => void,
    required = false,
  ) {
    return (
      <label className="block">
        <span className="mb-1 block text-small font-medium text-neutral-700">
          {label}
          {required && <span className="text-danger"> *</span>}
        </span>
        <select
          value={value === null ? NONE : String(value)}
          onChange={(e) =>
            onChange(e.target.value === NONE ? null : Number(e.target.value))
          }
          className="w-full rounded-sm border border-neutral-200 px-2 py-1 text-body focus:border-brand-700 focus:outline-hidden focus:ring-1 focus:ring-brand-700"
        >
          <option value={NONE}>{required ? t("mapping.chooseColumn") : t("mapping.none")}</option>
          {headers.map((h, i) => (
            <option key={i} value={i}>
              {h || t("mapping.column", { number: i + 1 })}
            </option>
          ))}
        </select>
      </label>
    );
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-800/40 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-transactions-title"
        className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-lg bg-neutral-0 shadow-xl"
      >
        <div className="flex items-center justify-between border-b border-neutral-200 px-300 py-200">
          <h2 id="import-transactions-title" className="text-h3 font-semibold text-neutral-800">
            {t("title")}
          </h2>
          <button
            type="button"
            onClick={onClose}
            title={tCommon("close")}
            className="rounded-sm p-1 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-600"
          >
            <Icon name="close" label={tCommon("close")} className="text-[1.2em]" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-300 py-300">
          {step === "select" && (
            <div className="space-y-3">
              <p className="text-body text-neutral-600">{t("select.intro")}</p>
              <input
                type="file"
                aria-label={t("select.fileLabel")}
                accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleFile(file);
                }}
                className="block w-full text-body file:me-3 file:rounded-sm file:border-0 file:bg-brand-700 file:px-3 file:py-1.5 file:text-small file:font-medium file:text-white hover:file:bg-brand-800"
              />
              <p className="text-small text-neutral-600">{t("select.legacyNote")}</p>
              {fileError.error && (
                <ImportFileError error={fileError.error} reported={fileError.reported} />
              )}
            </div>
          )}

          <DetectingStep
            active={step === "detecting"}
            fileName={fileName}
            onSkip={skipDetection}
          />

          {step === "mapping" && (
            <div className="space-y-4">
              <p className="text-body text-neutral-600">
                {fileName
                  ? t.rich("mapping.intro", {
                      name: fileName,
                      file: (chunks) => <strong>{chunks}</strong>,
                    })
                  : t("mapping.introNoName")}
              </p>

              <DetectedMappingNote autoDetected={autoDetected} />

              {rawTable.length > 1 && (
                <div>
                  <label className="mb-1 block text-small font-medium text-neutral-700">
                    {t("mapping.headerRow")}
                  </label>
                  <p className="mb-2 text-small text-neutral-600">
                    {t("mapping.headerRowHelp")}
                  </p>
                  <div className="overflow-x-auto rounded-sm border border-neutral-200">
                    <table className="w-full text-small">
                      <tbody>
                        {rawTable.slice(0, 8).map((row, i) => (
                          <tr
                            key={i}
                            onClick={() => applyHeaderRow(rawTable, i)}
                            className={
                              "cursor-pointer border-t border-neutral-100 first:border-t-0 " +
                              (i === headerRowIndex
                                ? "bg-brand-700/10"
                                : "hover:bg-neutral-100")
                            }
                          >
                            <td className="w-6 px-2 py-1">
                              <input
                                type="radio"
                                name="header-row"
                                aria-label={t("mapping.useRowAsHeader", { row: i + 1 })}
                                checked={i === headerRowIndex}
                                onChange={() => applyHeaderRow(rawTable, i)}
                              />
                            </td>
                            {row.map((cell, ci) => (
                              <td
                                key={ci}
                                className="max-w-32 truncate px-2 py-1"
                              >
                                {cell || (
                                  <span className="text-neutral-500">—</span>
                                )}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {columnSelect(t("mapping.fields.date"), mapping.date, (v) =>
                  setMapping((m) => ({ ...m, date: v })),
                  true,
                )}
                {columnSelect(t("mapping.fields.payee"), mapping.payee, (v) =>
                  setMapping((m) => ({ ...m, payee: v })),
                )}
                {columnSelect(t("mapping.fields.memo"), mapping.memo, (v) =>
                  setMapping((m) => ({ ...m, memo: v })),
                )}
              </div>

              {mapping.date !== null && (
                <div>
                  <label className="mb-1 block text-small font-medium text-neutral-700">
                    {t("mapping.dateFormat")}
                  </label>
                  <p className="mb-2 text-small text-neutral-600">
                    {t("mapping.dateFormatHelp")}
                  </p>
                  <div className="flex gap-1 text-small">
                    {DATE_ORDER_CHOICES.map((value) => (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setDateOrder(value)}
                        className={
                          "rounded-sm border px-2 py-1 " +
                          (dateOrder === value
                            ? "border-brand-700 bg-brand-700/10 text-brand-700"
                            : "border-neutral-200 text-neutral-600 hover:bg-neutral-100")
                        }
                      >
                        {t(`mapping.dateOrders.${value}`)}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label className="mb-1 block text-small font-medium text-neutral-700">
                  {t("mapping.amount")}
                </label>
                <div className="mb-2 flex gap-1 text-small">
                  <button
                    type="button"
                    onClick={() =>
                      setMapping((m) => ({ ...m, amountMode: "single" }))
                    }
                    className={
                      "rounded-sm border px-2 py-1 " +
                      (mapping.amountMode === "single"
                        ? "border-brand-700 bg-brand-700/10 text-brand-700"
                        : "border-neutral-200 text-neutral-600 hover:bg-neutral-100")
                    }
                  >
                    {t("mapping.singleColumn")}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setMapping((m) => ({ ...m, amountMode: "split" }))
                    }
                    className={
                      "rounded-sm border px-2 py-1 " +
                      (mapping.amountMode === "split"
                        ? "border-brand-700 bg-brand-700/10 text-brand-700"
                        : "border-neutral-200 text-neutral-600 hover:bg-neutral-100")
                    }
                  >
                    {t("mapping.splitColumns")}
                  </button>
                </div>

                {mapping.amountMode === "single" ? (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {columnSelect(
                      t("mapping.fields.amountSigned"),
                      mapping.amount,
                      (v) => setMapping((m) => ({ ...m, amount: v })),
                      true,
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {columnSelect(t("mapping.fields.inflow"), mapping.inflow, (v) =>
                      setMapping((m) => ({ ...m, inflow: v })),
                    )}
                    {columnSelect(t("mapping.fields.outflow"), mapping.outflow, (v) =>
                      setMapping((m) => ({ ...m, outflow: v })),
                    )}
                  </div>
                )}

                {flipSign && mapping.amountMode === "single" && (
                  <p className="mt-2 flex items-start gap-1.5 text-small text-neutral-600">
                    <Icon
                      name="info"
                      className="mt-0.5 shrink-0 text-[1.1em]"
                    />
                    {t("mapping.flipNote")}
                  </p>
                )}
              </div>
            </div>
          )}

          {step === "preview" && (
            <div className="space-y-3">
              <DetectedPreviewBanner
                autoDetected={autoDetected}
                onFix={() => setStep("mapping")}
                disabled={pending}
              />
              <div className="flex flex-wrap items-center justify-between gap-2 text-small text-neutral-600">
                <span>
                  {[
                    t("preview.parsed", { count: rows.length }),
                    t("preview.willImport", { count: includedCount }),
                    duplicateCount > 0 && t("preview.duplicates", { count: duplicateCount }),
                    errorCount > 0 && t("preview.errors", { count: errorCount }),
                    checkingDuplicates && t("preview.checking"),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => toggleAll(true)}
                    className="text-brand-700 hover:underline"
                  >
                    {t("preview.selectAll")}
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleAll(false)}
                    className="text-brand-700 hover:underline"
                  >
                    {t("preview.selectNone")}
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto rounded-sm border border-neutral-200">
                <table className="w-full text-small">
                  <thead className="bg-neutral-100 text-neutral-600">
                    <tr>
                      <th className="w-8 px-2 py-1">
                        <span className="sr-only">{t("preview.columns.include")}</span>
                      </th>
                      <th className="px-2 py-1 text-start font-medium">{t("preview.columns.date")}</th>
                      <th className="px-2 py-1 text-start font-medium">{t("preview.columns.payee")}</th>
                      <th className="px-2 py-1 text-start font-medium">{t("preview.columns.memo")}</th>
                      <th className="px-2 py-1 text-end font-medium">{t("preview.columns.amount")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr
                        key={r.rowIndex}
                        title={
                          r.error
                            ? t(`preview.rowErrors.${r.error}`)
                            : r.duplicate
                              ? t("preview.possibleDuplicate")
                              : undefined
                        }
                        className={
                          "border-t border-neutral-100 " +
                          (r.error
                            ? "text-neutral-500"
                            : r.duplicate
                              ? "bg-warning/10"
                              : "")
                        }
                      >
                        <td className="px-2 py-1">
                          <input
                            type="checkbox"
                            aria-label={t("preview.includeRow", { row: r.rowIndex })}
                            checked={r.included}
                            disabled={!!r.error}
                            onChange={() => toggleRow(r.rowIndex)}
                          />
                        </td>
                        <td className="px-2 py-1">{r.date || "—"}</td>
                        <td className="max-w-40 truncate px-2 py-1">
                          {r.payeeName || "—"}
                        </td>
                        <td className="max-w-40 truncate px-2 py-1">
                          {r.memo || "—"}
                        </td>
                        <td
                          className={
                            "px-2 py-1 text-end " +
                            (r.error
                              ? ""
                              : r.amount < 0
                                ? "text-danger"
                                : "text-success")
                          }
                        >
                          {r.error
                            ? "—"
                            : formatMilliunits(numberToMilliunits(r.amount), currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-neutral-200 px-300 py-200">
          <button
            type="button"
            onClick={() => {
              if (step === "detecting") {
                detectionRequest.current++;
                setStep("select");
              } else if (step === "mapping") setStep("select");
              else if (step === "preview") setStep("mapping");
              else onClose();
            }}
            disabled={pending}
            className="rounded-sm px-3 py-1.5 text-small text-neutral-600 hover:bg-neutral-100 disabled:opacity-50"
          >
            {step === "select" ? tCommon("cancel") : t("back")}
          </button>

          {step === "mapping" && (
            <button
              type="button"
              onClick={() => goToPreview()}
              disabled={!mappingValid}
              className="rounded-sm bg-brand-700 px-3 py-1.5 text-small font-medium text-white hover:bg-brand-800 disabled:opacity-50"
            >
              {t("mapping.continue")}
            </button>
          )}

          {step === "preview" && (
            <button
              type="button"
              onClick={handleImport}
              disabled={pending || includedCount === 0}
              className="rounded-sm bg-brand-700 px-3 py-1.5 text-small font-medium text-white hover:bg-brand-800 disabled:opacity-50"
            >
              {pending ? t("preview.importing") : t("preview.importCount", { count: includedCount })}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
