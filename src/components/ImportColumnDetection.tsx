"use client";

import { useTranslations } from "next-intl";
import { Icon } from "@/components/Icon";

/**
 * The bits of File Import's UI that belong to AI column detection (#197,
 * docs/adr/0014), kept out of ImportTransactionsModal to keep that one
 * readable.
 */

export type AutoDetected = "skipped" | "prefilled" | "failed" | null;

/** Shown while the detection request runs. */
export function DetectingStep({
  active,
  fileName,
  onSkip,
}: {
  active: boolean;
  fileName: string;
  onSkip: () => void;
}) {
  const t = useTranslations("fileImport.detection");
  if (!active) return null;
  return (
    <div className="space-y-3" role="status">
      <p className="text-body text-neutral-600">
        {fileName
          ? t.rich("detecting", { name: fileName, file: (chunks) => <strong>{chunks}</strong> })
          : t("detectingNoName")}
      </p>
      <p className="text-small text-neutral-600">{t("masked")}</p>
      <button type="button" onClick={onSkip} className="text-small text-brand-700 hover:underline">
        {t("skip")}
      </button>
    </div>
  );
}

/** On the mapping step: whether its columns came from detection, or detection failed. */
export function DetectedMappingNote({ autoDetected }: { autoDetected: AutoDetected }) {
  const t = useTranslations("fileImport.detection");
  if (!autoDetected) return null;
  return (
    <p className="flex items-start gap-1.5 text-small text-neutral-600">
      <Icon name="info" className="mt-0.5 shrink-0 text-[1.1em]" />
      {t(autoDetected)}
    </p>
  );
}

/** On the preview step, after detection skipped the mapping step. */
export function DetectedPreviewBanner({
  autoDetected,
  onFix,
  disabled,
}: {
  autoDetected: AutoDetected;
  onFix: () => void;
  disabled: boolean;
}) {
  const t = useTranslations("fileImport.detection");
  if (autoDetected !== "skipped") return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-sm bg-brand-700/10 px-2 py-1.5 text-small text-neutral-700">
      <span className="flex items-center gap-1.5">
        <Icon name="info" className="shrink-0 text-[1.1em]" />
        {t("detected")}
      </span>
      <button
        type="button"
        onClick={onFix}
        disabled={disabled}
        className="font-medium text-brand-700 hover:underline disabled:opacity-50"
      >
        {t("fix")}
      </button>
    </div>
  );
}
