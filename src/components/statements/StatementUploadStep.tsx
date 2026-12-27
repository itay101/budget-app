"use client";

import { useTranslations } from "next-intl";
import { Icon } from "@/components/Icon";

/** Choosing a statement file: the bank account's, or a card's. */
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
  return (
    <div className="space-y-200">
      <p className="text-body text-neutral-800">{intro}</p>
      <p className="flex items-start gap-1.5 text-small text-neutral-600">
        <Icon name="lock" className="mt-0.5 shrink-0 text-[1.1em]" />
        {t("privacy")}
      </p>
      <label className="block">
        <span className="mb-1 block text-small font-medium text-neutral-700">{fileLabel}</span>
        <input
          type="file"
          accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onFile(file);
          }}
          className="block w-full text-small"
        />
      </label>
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
