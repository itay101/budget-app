"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { MoneyInput } from "@/components/MoneyInput";
import { formatMilliunits } from "@/lib/money";
import { currentBudgetMonth, formatBudgetMonth } from "@/lib/budgetMonth";
import {
  GOAL_KINDS,
  MAX_GOALS,
  MAX_GOAL_NAME_LENGTH,
  defaultGoalMonth,
  readGoals,
  type Goal,
  type GoalDraft,
  type GoalKind,
} from "@/lib/statementGoals";
import { inputClass, primaryButtonClass, quietButtonClass } from "./styles";

/** One goal: its name (typed for Other), amount and month. */
function GoalRow({ draft, currency, minMonth, onChange, onRemove }: {
  draft: GoalDraft;
  currency: string;
  minMonth: string;
  onChange: (change: Partial<GoalDraft>) => void;
  onRemove: () => void;
}) {
  const t = useTranslations("statements.goals");
  const label = t(`kinds.${draft.kind}`);
  return (
    <li data-testid="statement-goal" className="space-y-2 rounded-lg border border-neutral-200 p-200">
      <div className="flex items-center justify-between gap-2">
        <p className="text-body font-medium text-neutral-800">{label}</p>
        <button type="button" onClick={onRemove} className={quietButtonClass} aria-label={`${t("remove")}: ${label}`}>
          {t("remove")}
        </button>
      </div>
      {draft.kind === "other" && (
        <label className="block text-small text-neutral-700">
          {t("name")}
          <input
            value={draft.name}
            maxLength={MAX_GOAL_NAME_LENGTH}
            onChange={(e) => onChange({ name: e.target.value })}
            className={inputClass}
          />
        </label>
      )}
      <div className="grid grid-cols-2 gap-2">
        <label className="block text-small text-neutral-700">
          {t("amount")}
          <MoneyInput
            currency={currency}
            min={0}
            value={draft.amount}
            onChange={(e) => onChange({ amount: e.target.value })}
            aria-label={`${t("amount")}: ${label}`}
            className={inputClass}
          />
        </label>
        <label className="block text-small text-neutral-700">
          {t("month")}
          <input
            type="month"
            min={minMonth}
            value={draft.month}
            onChange={(e) => onChange({ month: e.target.value })}
            aria-label={`${t("month")}: ${label}`}
            className={inputClass}
          />
        </label>
      </div>
    </li>
  );
}

/** A button per goal kind, to add one. */
function AddGoalButtons({ disabled, onAdd }: { disabled: boolean; onAdd: (kind: GoalKind) => void }) {
  const t = useTranslations("statements.goals");
  return (
    <div className="space-y-1">
      <p className="text-small font-medium text-neutral-700">{t("add")}</p>
      <div className="flex flex-wrap gap-2">
        {GOAL_KINDS.map((kind) => (
          <button
            key={kind}
            type="button"
            disabled={disabled}
            onClick={() => onAdd(kind)}
            className="rounded-full border border-neutral-200 px-3 py-1 text-small text-neutral-800 hover:bg-neutral-100 disabled:opacity-50"
          >
            + {t(`kinds.${kind}`)}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * The goals (#344, plan #336): picked from a short list, each with an
 * amount and a month; each becomes a category with a dated Have a balance
 * of. Optional: the plan can be suggested with none. Get a month ahead
 * starts at about a month of the statement's spending.
 */
export function StatementGoalsStep({
  currency,
  monthlySpend,
  initialDrafts,
  onDraftsChange,
  onContinue,
}: {
  currency: string;
  /** About a month of spending, in milliunits, for Get a month ahead. */
  monthlySpend: number;
  /** The goals as they were, when the user comes back from the review. */
  initialDrafts: GoalDraft[];
  /** Each change to the goals, to save the analysis (ADR 0032). */
  onDraftsChange: (drafts: GoalDraft[]) => void;
  onContinue: (goals: Goal[], drafts: GoalDraft[]) => void;
}) {
  const t = useTranslations("statements.goals");
  const today = useMemo(() => new Date(), []);
  const [drafts, setDrafts] = useState<GoalDraft[]>(initialDrafts);
  const nextId = useRef(Math.max(-1, ...initialDrafts.map((d) => d.id)) + 1);
  const goals = readGoals(drafts, today);
  const onDraftsChangeRef = useRef(onDraftsChange);
  useEffect(() => {
    onDraftsChangeRef.current = onDraftsChange;
  });
  useEffect(() => onDraftsChangeRef.current(drafts), [drafts]);

  const add = (kind: GoalKind) =>
    setDrafts((current) => [
      ...current,
      {
        id: nextId.current++,
        kind,
        name: "",
        amount: kind === "monthAhead" ? String(Math.ceil(monthlySpend / 1000)) : "",
        month: defaultGoalMonth(today),
      },
    ]);
  const update = (id: number, change: Partial<GoalDraft>) =>
    setDrafts((current) => current.map((d) => (d.id === id ? { ...d, ...change } : d)));

  return (
    <div className="space-y-200">
      <p className="text-body text-neutral-800">{t("intro", { max: MAX_GOALS })}</p>
      {drafts.length === 0 ? (
        <p className="text-small text-neutral-600">{t("none")}</p>
      ) : (
        <ul className="space-y-2">
          {drafts.map((draft) => (
            <GoalRow
              key={draft.id}
              draft={draft}
              currency={currency}
              minMonth={formatBudgetMonth(currentBudgetMonth(today))}
              onChange={(change) => update(draft.id, change)}
              onRemove={() => setDrafts((current) => current.filter((d) => d.id !== draft.id))}
            />
          ))}
        </ul>
      )}
      {drafts.some((d) => d.kind === "monthAhead") && monthlySpend > 0 && (
        <p className="text-small text-neutral-600">{t("monthAheadHelp", { amount: formatMilliunits(monthlySpend, currency) })}</p>
      )}
      <AddGoalButtons disabled={drafts.length >= MAX_GOALS} onAdd={add} />
      {drafts.length > 0 && !goals && <p className="text-small text-danger">{t("invalid")}</p>}
      <div className="flex justify-end">
        <button type="button" disabled={!goals} onClick={() => goals && onContinue(goals, drafts)} className={primaryButtonClass}>
          {t("continue")}
        </button>
      </div>
    </div>
  );
}
