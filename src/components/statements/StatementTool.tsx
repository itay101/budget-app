"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { isLocale, DEFAULT_LOCALE } from "@/lib/locale";
import type { StatementRow } from "@/lib/statementCards";
import { cardsForSpending, type CardDraft } from "@/lib/statementReading";
import type { CardForSpending, GroupSpend } from "@/lib/statementSpending";
import { suggestPlan, type ExistingCategory, type PlanLabels, type SuggestedPlan } from "@/lib/statementPlan";
import type { Goal, GoalDraft } from "@/lib/statementGoals";
import { StatementSteps, type StepName } from "./StatementSteps";
import { StatementFileReader, type DetectColumns } from "./StatementFileReader";
import { StatementCardsStep, type OpenedCards } from "./StatementCardsStep";
import { StatementDoneStep } from "./StatementDoneStep";
import { StatementCardFilesStep } from "./StatementCardFilesStep";
import { StatementSpendingStep, type SortPayees } from "./StatementSpendingStep";
import { StatementGoalsStep } from "./StatementGoalsStep";
import { StatementReviewStep, type ApplyStatementPlan } from "./StatementReviewStep";
import { ASKED_MONTHS } from "./styles";

type Card = { key: string; name: string };

type Stage =
  | { step: "bank" }
  | { step: "cards"; bankRows: StatementRow[] }
  | { step: "opened"; bankRows: StatementRow[]; result: OpenedCards; cards: Card[] }
  | { step: "cardFiles"; bankRows: StatementRow[]; cards: Card[] }
  | { step: "spending"; bankRows: StatementRow[]; cards: CardForSpending[]; cardRows: StatementRow[] }
  | { step: "goals"; spend: GroupSpend[]; months: number; drafts: GoalDraft[] }
  | { step: "review"; plan: SuggestedPlan; back: GoalsStage };

type GoalsStage = Extract<Stage, { step: "goals" }>;

const STEP_STRIP: Record<Stage["step"], StepName> = {
  bank: "upload",
  cards: "cards",
  opened: "cards",
  cardFiles: "spending",
  spending: "spending",
  goals: "goals",
  review: "review",
};

/** About a month of the spending, for the Get a month ahead goal. */
const monthlySpend = (spend: GroupSpend[], months: number) =>
  Math.round(spend.reduce((sum, s) => sum + s.total, 0) / Math.max(1, months));

/** The names a suggested plan takes in the user's language. */
function usePlanLabels(): PlanLabels {
  const t = useTranslations("statements");
  return useMemo(
    () => ({
      spendingGroup: (group) => t(`groups.${group}`),
      goal: (kind) => t(`goals.kinds.${kind}`),
      everydayGroup: t("plan.everydayGroup"),
      goalsGroup: t("plan.goalsGroup"),
    }),
    [t],
  );
}

/** The goals and the suggested plan's review (#344). */
function PlanSteps({ stage, budgetId, currency, locale, existingCategories, applyStatementPlan, onStage }: {
  stage: GoalsStage | Extract<Stage, { step: "review" }>;
  budgetId: string;
  currency: string;
  locale: string;
  existingCategories: ExistingCategory[];
  applyStatementPlan: ApplyStatementPlan;
  onStage: (stage: Stage) => void;
}) {
  const labels = usePlanLabels();

  function toReview(goals: Goal[], back: GoalsStage) {
    const plan = suggestPlan({
      spend: back.spend,
      months: back.months,
      goals,
      locale: isLocale(locale) ? locale : DEFAULT_LOCALE,
      today: new Date(),
      labels,
    });
    onStage({ step: "review", plan, back });
  }

  if (stage.step === "goals") {
    return (
      <StatementGoalsStep
        currency={currency}
        monthlySpend={monthlySpend(stage.spend, stage.months)}
        initialDrafts={stage.drafts}
        onContinue={(goals, drafts) => toReview(goals, { ...stage, drafts })}
      />
    );
  }
  return (
    <StatementReviewStep
      budgetId={budgetId}
      plan={stage.plan}
      existing={existingCategories}
      currency={currency}
      locale={locale}
      applyStatementPlan={applyStatementPlan}
      onBack={() => onStage(stage.back)}
    />
  );
}

/**
 * The Statement Tool (#342, #343, #344, plan #336): the bank account's
 * statement, the cards it paid (opened add only), each card's own statement
 * if the user has it, spending sorted into groups, goals, then a suggested
 * plan of categories and targets to review and add. Every file is read here
 * in the browser and never kept (docs/adr/0028); only column detection's
 * masked sample and the payee names for sorting leave it (docs/adr/0029),
 * and applying sends only the kept names and targets (docs/adr/0031).
 */
export function StatementTool({
  budgetId,
  currency,
  locale,
  accountNames,
  columnDetection,
  detectStatementColumns,
  openStatementCards,
  sortStatementPayees,
  existingCategories,
  applyStatementPlan,
}: {
  budgetId: string;
  currency: string;
  locale: string;
  accountNames: string[];
  columnDetection: boolean;
  detectStatementColumns: DetectColumns;
  openStatementCards: (formData: FormData) => Promise<OpenedCards>;
  sortStatementPayees: SortPayees;
  existingCategories: ExistingCategory[];
  applyStatementPlan: ApplyStatementPlan;
}) {
  const t = useTranslations("statements");
  const [stage, setStage] = useState<Stage>({ step: "bank" });

  // With no cards to ask about, the card statements step is skipped.
  function toCardFiles(bankRows: StatementRow[], cards: Card[]) {
    if (cards.length > 0) setStage({ step: "cardFiles", bankRows, cards });
    else setStage({ step: "spending", bankRows, cards: [], cardRows: [] });
  }

  const withCards = (drafts: CardDraft[]) => cardsForSpending(drafts, accountNames);

  return (
    <div className="max-w-2xl space-y-300 rounded-lg border border-neutral-200 bg-neutral-0 p-300">
      <StatementSteps current={STEP_STRIP[stage.step]} />
      {stage.step === "bank" && (
        <StatementFileReader
          budgetId={budgetId}
          intro={t("upload.intro", { months: ASKED_MONTHS })}
          fileLabel={t("upload.fileLabel")}
          continueLabel={t("mapping.continue")}
          columnDetection={columnDetection}
          detectStatementColumns={detectStatementColumns}
          onRows={(bankRows) => setStage({ step: "cards", bankRows })}
        />
      )}
      {stage.step === "cards" && (
        <StatementCardsStep
          budgetId={budgetId}
          rows={stage.bankRows}
          locale={locale}
          currency={currency}
          accountNames={accountNames}
          openStatementCards={openStatementCards}
          onOpened={(result, drafts) =>
            setStage({ step: "opened", bankRows: stage.bankRows, result, cards: withCards(drafts) })
          }
          onSkip={(drafts) => toCardFiles(stage.bankRows, withCards(drafts))}
          onBack={() => setStage({ step: "bank" })}
        />
      )}
      {stage.step === "opened" && (
        <StatementDoneStep result={stage.result} onContinue={() => toCardFiles(stage.bankRows, stage.cards)} />
      )}
      {stage.step === "cardFiles" && (
        <StatementCardFilesStep
          budgetId={budgetId}
          cards={stage.cards}
          columnDetection={columnDetection}
          detectStatementColumns={detectStatementColumns}
          onContinue={(cards, cardRows) => setStage({ step: "spending", bankRows: stage.bankRows, cards, cardRows })}
        />
      )}
      {stage.step === "spending" && (
        <StatementSpendingStep
          budgetId={budgetId}
          bankRows={stage.bankRows}
          cards={stage.cards}
          cardRows={stage.cardRows}
          currency={currency}
          aiSorting={columnDetection}
          sortStatementPayees={sortStatementPayees}
          onContinue={(spend, months) => setStage({ step: "goals", spend, months, drafts: [] })}
        />
      )}
      {(stage.step === "goals" || stage.step === "review") && (
        <PlanSteps
          stage={stage}
          budgetId={budgetId}
          currency={currency}
          locale={locale}
          existingCategories={existingCategories}
          applyStatementPlan={applyStatementPlan}
          onStage={setStage}
        />
      )}
    </div>
  );
}
