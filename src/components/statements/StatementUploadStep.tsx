"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@/components/Icon";
import { primaryButtonClass } from "./styles";

/**
 * Choosing a statement file: the bank account's, or a card's. A drop area
 * with an upload button (#377): the file input lies over the whole area,
 * clear, so a click anywhere opens the file picker and a file dropped on it
 * is taken the same way.
 */
export function StatementUploadStep({
  intro,
  fileLabel,
  error,
  onFile,
}: {
  intro: string;
  fileLabel: string;
  error: string | null;
  onFile: (file: File) => void;
}) {
  const t = useTranslations("statements.upload");
  const [dragging, setDragging] = useState(false);
  return (
    <div className="space-y-200">
      <p className="text-body text-neutral-800">{intro}</p>
      <p className="flex items-start gap-1.5 text-small text-neutral-600">
        <Icon name="lock" className="mt-0.5 shrink-0 text-[1.1em]" />
        {t("privacy")}
      </p>
      <div
        data-testid="statement-drop-area"
        className={`relative flex flex-col items-center gap-2 rounded-lg border-2 border-dashed px-300 py-400 text-center focus-within:ring-2 focus-within:ring-brand-700 ${
          dragging ? "border-brand-700 bg-brand-50" : "border-neutral-300 hover:border-brand-700"
        }`}
      >
        <Icon name="upload_file" className="text-[2rem] text-brand-700" />
        <p className="text-body font-medium text-neutral-800">{t("drop")}</p>
        <span aria-hidden="true" className={primaryButtonClass}>
          {t("choose")}
        </span>
        <p className="text-small text-neutral-600">{t("types")}</p>
        <input
          type="file"
          aria-label={fileLabel}
          title=""
          accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          onDragEnter={() => setDragging(true)}
          onDragLeave={() => setDragging(false)}
          onDrop={() => setDragging(false)}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onFile(file);
          }}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
      </div>
      {error && <p className="text-small text-danger">{error}</p>}
    </div>
  );
}

/** Shown while column detection runs on the masked sample (docs/adr/0014). */
export function StatementDetectingStep({ fileName, onSkip }: { fileName: string; onSkip: () => void }) {
  const t = useTranslations("statements");
  return (
    <div className="space-y-2" role="status">
      <p className="text-body text-neutral-600">{t("detecting", { name: fileName })}</p>
      <p className="text-small text-neutral-600">{t("detectingMasked")}</p>
      <button type="button" onClick={onSkip} className="text-small text-brand-700 hover:underline">
        {t("skipDetection")}
      </button>
    </div>
  );
}
