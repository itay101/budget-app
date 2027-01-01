"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useServerAction } from "@/components/useServerAction";
import {
  existingByName,
  reviewState,
  type ExistingCategory,
  type PlanCategory,
  type ReviewState,
  type SuggestedPlan,
} from "@/lib/statementPlan";
import { planToJson, type ApplyPlan } from "@/lib/statementApply";
import { formatMilliunits } from "@/lib/money";
import { targetText } from "./format";
import { primaryButtonClass, quietButtonClass } from "./styles";

import type { AppliedPlan } from "@/app/(app)/statements/applyStatementPlan";

export type ApplyStatementPlan = (formData: FormData) => Promise<AppliedPlan>;

/** One suggested category: tick to keep, its target, and what applying it does. */
function ReviewRow({ category, state, kept, currency, locale, onToggle }: {
  category: PlanCategory;
  state: ReviewState;
  kept: boolean;
  currency: string;
  locale: string;
  onToggle: () => void;
}) {
  const t = useTranslations("statements.review");
  return (
    <li data-testid="plan-category" className="flex items-start gap-2 py-1.5">
      <input
        type="checkbox"
        checked={kept}
        onChange={onToggle}
        aria-label={t("keep", { name: category.name })}
        className="mt-1 size-4 accent-brand-700"
      />
      <div className="min-w-0">
        <p className="text-body text-neutral-800">{category.name}</p>
        <p dir="auto" className="text-small text-neutral-700">
          {targetText(t, category.target, currency, locale)}
        </p>
        {category.trimmedFrom !== undefined && (
          <p className="text-small text-neutral-600">
            {t("trimmed", { amount: formatMilliunits(category.trimmedFrom, currency) })}
          </p>
        )}
        <p className="text-small text-neutral-600">{t(state)}</p>
      </div>
    </li>
  );
}

/** What the user kept, as the apply action takes it. */
function keptPlan(plan: SuggestedPlan, kept: Record<string, boolean>, states: Record<string, ReviewState>): ApplyPlan {
  return {
    groups: plan.groups
      .map((g) => ({
        name: g.name,
        categories: g.categories
          .filter((c) => kept[c.key])
          .map((c) => ({ name: c.name, target: c.target, replaceTarget: states[c.key] === "hasTarget" })),
      }))
      .filter((g) => g.categories.length > 0),
  };
}

/** What applying did, and the way to the budget. */
function AppliedSummary({ result }: { result: AppliedPlan }) {
  const t = useTranslations("statements");
  return (
    <div className="space-y-200">
      <p role="status" className="text-body text-neutral-800">
        {t("review.applied", { added: result.categoriesAdded, targets: result.targetsSet })}
      </p>
      {result.targetsKept > 0 && <p className="text-small text-neutral-600">{t("review.kept", { count: result.targetsKept })}</p>}
      <div className="flex justify-end">
        <Link href="/budget" className={primaryButtonClass}>
          {t("done.toBudget")}
        </Link>
      </div>
    </div>
  );
}

/**
 * Review and apply (#344, docs/adr/0031): the suggested categories and
 * targets, grouped as they'd be added. Each is ticked to keep; one the
 * Budget already has with a target starts unticked, and ticking it
 * replaces that target. Applying only adds.
 */
export function StatementReviewStep({
  budgetId,
  plan,
  existing,
  currency,
  locale,
  applyStatementPlan,
  onBack,
}: {
  budgetId: string;
  plan: SuggestedPlan;
  existing: ExistingCategory[];
  currency: string;
  locale: string;
  applyStatementPlan: ApplyStatementPlan;
  onBack: () => void;
}) {
  const t = useTranslations("statements.review");
  const states = useMemo(() => {
    const byName = existingByName(existing);
    return Object.fromEntries(plan.groups.flatMap((g) => g.categories.map((c) => [c.key, reviewState(c.name, byName)])));
  }, [plan, existing]);
  const [kept, setKept] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(Object.entries(states).map(([key, state]) => [key, state !== "hasTarget"])),
  );
  const [result, setResult] = useState<AppliedPlan | null>(null);
  const applyAction = useServerAction(applyStatementPlan);
  const count = Object.values(kept).filter(Boolean).length;

  async function apply() {
    const applied = await applyAction
      .run({ budgetId, plan: planToJson(keptPlan(plan, kept, states)) })
      .catch(() => undefined); // shown via applyAction.error
    if (applied) setResult(applied);
  }

  if (result) return <AppliedSummary result={result} />;

  return (
    <div className="space-y-200">
      {plan.groups.length === 0 ? (
        <p className="text-body text-neutral-600">{t("none")}</p>
      ) : (
        <>
          <p className="text-body text-neutral-800">{t("intro")}</p>
          <p className="text-small text-neutral-600">{t("addOnly")}</p>
          {plan.groups.map((group) => (
            <section key={group.name} className="space-y-1">
              <h2 className="text-small font-medium text-neutral-700">{group.name}</h2>
              <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 px-200">
                {group.categories.map((category) => (
                  <ReviewRow
                    key={category.key}
                    category={category}
                    state={states[category.key]}
                    kept={kept[category.key] ?? false}
                    currency={currency}
                    locale={locale}
                    onToggle={() => setKept((current) => ({ ...current, [category.key]: !current[category.key] }))}
                  />
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
      {applyAction.error && <p className="text-small text-danger">{applyAction.error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onBack} className={quietButtonClass}>
          {t("back")}
        </button>
        <button type="button" disabled={count === 0 || applyAction.pending} onClick={() => void apply()} className={primaryButtonClass}>
          {applyAction.pending ? t("applying") : t("apply", { count })}
        </button>
      </div>
    </div>
  );
}
