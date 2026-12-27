"use client";

import { useTranslations } from "next-intl";

// <select> sentinel for "no column chosen" - "" is already the header-index
// string for column 0, so it can't double as "none".
const NONE = "__none__";

/**
 * One field's column picker on a column-mapping step: File Import's
 * (ImportTransactionsModal) and the Statement Tool's (#342). Lists the
 * header row's columns, a blank header by its number.
 */
export function ImportColumnSelect({
  label,
  headers,
  value,
  onChange,
  required = false,
}: {
  label: string;
  headers: string[];
  value: number | null;
  onChange: (value: number | null) => void;
  required?: boolean;
}) {
  const t = useTranslations("fileImport.mapping");
  return (
    <label className="block">
      <span className="mb-1 block text-small font-medium text-neutral-700">
        {label}
        {required && <span className="text-danger"> *</span>}
      </span>
      <select
        value={value === null ? NONE : String(value)}
        onChange={(e) => onChange(e.target.value === NONE ? null : Number(e.target.value))}
        className="w-full rounded-sm border border-neutral-200 px-2 py-1 text-body focus:border-brand-700 focus:outline-hidden focus:ring-1 focus:ring-brand-700"
      >
        <option value={NONE}>{required ? t("chooseColumn") : t("none")}</option>
        {headers.map((h, i) => (
          <option key={i} value={i}>
            {h || t("column", { number: i + 1 })}
          </option>
        ))}
      </select>
    </label>
  );
}
