"use client";

import { useTranslations } from "next-intl";

export type StepName = "upload" | "cards" | "spending" | "goals" | "review";

const STEPS: readonly StepName[] = ["upload", "cards", "spending", "goals", "review"];

/** The Statement Tool's step strip; `current` is marked for assistive tech too. */
export function StatementSteps({ current }: { current: StepName }) {
  const t = useTranslations("statements");
  return (
    <ol className="flex flex-wrap gap-2 text-small text-neutral-600" aria-label={t("stepsLabel")}>
      {STEPS.map((s, i) => (
        <li
          key={s}
          aria-current={s === current ? "step" : undefined}
          className={"rounded-full px-2 py-0.5 " + (s === current ? "bg-brand-700/10 font-medium text-brand-700" : "")}
        >
          {i + 1}. {t(`steps.${s}`)}
        </li>
      ))}
    </ol>
  );
}
