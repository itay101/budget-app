"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { DateOrder } from "@/lib/importParsing";
import { isMappingComplete, type ColumnMapping } from "@/lib/importPreview";
import { heuristicMapping, type ReadingSettings } from "@/lib/statementReading";
import { ImportColumnSelect } from "@/components/ImportColumnSelect";
import { inputClass, primaryButtonClass, quietButtonClass } from "./styles";

const DATE_ORDER_CHOICES = ["auto", "DMY", "MDY"] as const;
// How many of the file's first rows the header-row picker offers.
const HEADER_ROW_CHOICES = 15;

type MappingField = "date" | "payee" | "memo" | "amount" | "inflow" | "outflow";
const FIELD_LABELS = {
  date: "fields.date",
  payee: "fields.payee",
  memo: "fields.memo",
  amount: "fields.amountSigned",
  inflow: "fields.inflow",
  outflow: "fields.outflow",
} as const satisfies Record<MappingField, string>;

export type MappingNote = "detectionFailed" | "noRows" | null;

/**
 * Step 1b, when columns weren't detected with confidence: match the file's
 * columns, with File Import's own pickers and labels.
 */
export function StatementMappingStep({
  fileName,
  table,
  initial,
  note,
  continueLabel,
  onContinue,
  onBack,
}: {
  fileName: string;
  table: string[][];
  initial: ReadingSettings;
  note: MappingNote;
  continueLabel: string;
  onContinue: (settings: ReadingSettings) => void;
  onBack: () => void;
}) {
  const t = useTranslations("statements");
  const tMap = useTranslations("fileImport.mapping");
  const [settings, setSettings] = useState<ReadingSettings>(initial);
  const { mapping, headerRowIndex, dateOrder } = settings;
  const headers = table[headerRowIndex] ?? [];
  const setMapping = (change: Partial<ColumnMapping>) =>
    setSettings({ ...settings, mapping: { ...mapping, ...change } });
  const picker = (field: MappingField, required = false) => (
    <ImportColumnSelect
      label={tMap(FIELD_LABELS[field])}
      headers={headers}
      value={mapping[field]}
      onChange={(v) => setMapping({ [field]: v })}
      required={required}
    />
  );

  return (
    <div className="space-y-200">
      <p className="text-body text-neutral-800">{t("mapping.intro", { name: fileName })}</p>
      {note && <p className={"text-small " + (note === "noRows" ? "text-danger" : "text-neutral-600")}>{t(`mapping.${note}`)}</p>}
      <label className="block">
        <span className="mb-1 block text-small font-medium text-neutral-700">{tMap("headerRow")}</span>
        <select
          value={String(headerRowIndex)}
          onChange={(e) => {
            const index = Number(e.target.value);
            setSettings({ ...settings, headerRowIndex: index, mapping: heuristicMapping(table[index] ?? []) });
          }}
          className={inputClass}
        >
          {table.slice(0, HEADER_ROW_CHOICES).map((row, i) => (
            <option key={i} value={String(i)}>
              {tMap("useRowAsHeader", { row: i + 1 })}: {row.filter((c) => c.trim()).join(" · ").slice(0, 60)}
            </option>
          ))}
        </select>
      </label>
      <div className="grid gap-200 sm:grid-cols-2">
        {picker("date", true)}
        {picker("payee")}
        {picker("memo")}
        <label className="block">
          <span className="mb-1 block text-small font-medium text-neutral-700">{tMap("dateFormat")}</span>
          <select
            value={dateOrder}
            onChange={(e) => setSettings({ ...settings, dateOrder: e.target.value as "auto" | DateOrder })}
            className={inputClass}
          >
            {DATE_ORDER_CHOICES.map((o) => (
              <option key={o} value={o}>
                {tMap(`dateOrders.${o}`)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <fieldset className="space-y-2">
        <legend className="text-small font-medium text-neutral-700">{tMap("amount")}</legend>
        <div className="flex flex-wrap gap-300 text-small">
          {(["single", "split"] as const).map((mode) => (
            <label key={mode} className="flex items-center gap-1.5">
              <input
                type="radio"
                name="amountMode"
                checked={mapping.amountMode === mode}
                onChange={() => setMapping({ amountMode: mode })}
              />
              {tMap(mode === "single" ? "singleColumn" : "splitColumns")}
            </label>
          ))}
        </div>
        <div className="grid gap-200 sm:grid-cols-2">
          {mapping.amountMode === "single" ? (
            picker("amount", true)
          ) : (
            <>
              {picker("inflow")}
              {picker("outflow")}
            </>
          )}
        </div>
      </fieldset>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onBack} className={quietButtonClass}>
          {t("chooseAnother")}
        </button>
        <button
          type="button"
          disabled={!isMappingComplete(mapping)}
          onClick={() => onContinue(settings)}
          className={primaryButtonClass}
        >
          {continueLabel}
        </button>
      </div>
    </div>
  );
}
