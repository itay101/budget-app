"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { isLocale, DEFAULT_LOCALE, type Locale } from "@/lib/locale";
import type { StatementRow } from "@/lib/statementCards";
import type { StatementAccount } from "@/lib/statementBank";
import { cardsForSpending, type CardDraft } from "@/lib/statementReading";
import { buildSpending, groupSpend, spendingMonths, type CardForSpending, type PayeeSpend } from "@/lib/statementSpending";
import { suggestPlan, type ExistingCategory, type PlanLabels, type SuggestedPlan } from "@/lib/statementPlan";
import { defaultGoalMonth, readGoals, type Goal, type GoalDraft } from "@/lib/statementGoals";
import { bankCashFlow, cashFlowGoal, type CashFlow } from "@/lib/statementCashFlow";
import type { SpendingGroupId } from "@/lib/spendingGroups";
import type { SavedAnalysis } from "@/lib/statementAnalysis";
import { StatementSteps, type StepName } from "./StatementSteps";
import { StatementFileReader, type DetectColumns } from "./StatementFileReader";
import { StatementCardsStep, type OpenedCards } from "./StatementCardsStep";
import { StatementDoneStep } from "./StatementDoneStep";
import { StatementCardFilesStep } from "./StatementCardFilesStep";
import { StatementSpendingStep, type SortPayees } from "./StatementSpendingStep";
import { StatementGoalsStep } from "./StatementGoalsStep";
import { StatementReviewStep, type ApplyStatementPlan } from "./StatementReviewStep";
import { ResumeOffer, SavedNotice, type ClearAnalysis } from "./SavedNotice";
import { useAnalysisSaving, type SaveAnalysis, type SaveStatus } from "./useAnalysisSaving";
import { ASKED_MONTHS } from "./styles";

type Card = { key: string; name: string };

/** The spending as worked out from the files: what's saved from the spending step on (ADR 0032). */
type Analysis = {
  payees: PayeeSpend[];
  months: number;
  groups: Record<string, SpendingGroupId>;
  sorted: boolean;
  drafts: GoalDraft[];
  /** The bank account's average month (#379); missing on an analysis saved before it. */
  cashFlow?: CashFlow;
};

type Stage =
  | { step: "bank" }
  | { step: "cards"; bankRows: StatementRow[]; account: StatementAccount }
  | { step: "opened"; bankRows: StatementRow[]; result: OpenedCards; cards: Card[] }
  | { step: "cardFiles"; bankRows: StatementRow[]; cards: Card[] }
  | ({ step: "spending" } & Analysis)
  | ({ step: "goals" } & Analysis)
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

/** The goals the step starts with: the one the bank account's income and spending point to, if any (#379). */
function startingGoals(cashFlow: CashFlow, months: number, today: Date): GoalDraft[] {
  const goal = cashFlowGoal(cashFlow, months);
  return goal ? [{ id: 0, kind: goal.kind, name: "", amount: String(goal.amount), month: defaultGoalMonth(today) }] : [];
}

/** How much more goes out than comes in a month, when the goals start from paying off a debt (#379); 0 otherwise. */
function monthlyShortfall(a: Analysis): number {
  if (!a.cashFlow || cashFlowGoal(a.cashFlow, a.months)?.kind !== "payOffDebt") return 0;
  return a.cashFlow.spending - a.cashFlow.income;
}

/** About a month of the spending, for the Get a month ahead goal. */
const monthlySpend = (a: Analysis) =>
  Math.round(groupSpend(a.payees, a.groups).reduce((sum, s) => sum + s.total, 0) / Math.max(1, a.months));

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

type PlanInput = { labels: PlanLabels; locale: Locale };

function reviewStage(goals: Goal[], back: GoalsStage, { labels, locale }: PlanInput): Stage {
  const plan = suggestPlan({
    spend: groupSpend(back.payees, back.groups),
    months: back.months,
    goals,
    locale,
    today: new Date(),
    labels,
    shortfall: monthlyShortfall(back),
  });
  return { step: "review", plan, back };
}

/** Where a saved analysis picks up: its own step, or goals when its goals no longer read. Nothing saved: the bank statement. */
function resumedStage(saved: SavedAnalysis | null, input: PlanInput): Stage {
  if (!saved) return { step: "bank" };
  const analysis: Analysis = { ...saved, drafts: saved.goals };
  if (saved.step === "spending") return { step: "spending", ...analysis };
  const goalsStage: GoalsStage = { step: "goals", ...analysis };
  const goals = saved.step === "review" ? readGoals(saved.goals, new Date()) : null;
  return goals ? reviewStage(goals, goalsStage, input) : goalsStage;
}

function savedOnLabel(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
}

/**
 * The spending worked out from the files, as the spending step starts it:
 * the card files added so far, the goal the bank account's income and
 * spending point to (#379), nothing sorted yet.
 */
function spendingAnalysis(bankRows: StatementRow[], cards: CardForSpending[], cardRows: StatementRow[]): Analysis {
  const months = spendingMonths(bankRows);
  const cashFlow = bankCashFlow(bankRows);
  return {
    payees: buildSpending({ bankRows, cards, cardRows }),
    months,
    groups: {},
    sorted: false,
    drafts: startingGoals(cashFlow, months, new Date()),
    cashFlow,
  };
}

const savedFrom = (step: SavedAnalysis["step"], a: Analysis): SavedAnalysis => ({
  version: 1,
  step,
  months: a.months,
  payees: a.payees,
  groups: a.groups,
  sorted: a.sorted,
  goals: a.drafts,
  ...(a.cashFlow ? { cashFlow: a.cashFlow } : {}),
});

/**
 * What to save for the stage: nothing before the cards step is done. Once
 * the accounts are opened (or skipped) the analysis is saved as it would
 * start the spending step, the cards counted as their monthly charges, so
 * leaving the page then (the browser's Back, say) loses nothing (#382).
 */
function toSaved(stage: Stage): SavedAnalysis | null {
  switch (stage.step) {
    case "opened":
    case "cardFiles":
      return savedFrom("spending", spendingAnalysis(stage.bankRows, stage.cards.map((c) => ({ ...c, hasStatement: false })), []));
    case "spending":
    case "goals":
      return savedFrom(stage.step, stage);
    case "review":
      return savedFrom("review", stage.back);
    default:
      return null;
  }
}

/** The goals and the suggested plan's review (#344). */
function PlanSteps({ stage, budgetId, currency, locale, existingCategories, applyStatementPlan, planInput, onStage }: {
  stage: GoalsStage | Extract<Stage, { step: "review" }>;
  budgetId: string;
  currency: string;
  locale: string;
  existingCategories: ExistingCategory[];
  applyStatementPlan: ApplyStatementPlan;
  planInput: PlanInput;
  onStage: (stage: Stage) => void;
}) {
  if (stage.step === "goals") {
    return (
      <StatementGoalsStep
        currency={currency}
        monthlySpend={monthlySpend(stage)}
        cashFlow={stage.cashFlow ?? null}
        months={stage.months}
        initialDrafts={stage.drafts}
        onDraftsChange={(drafts) => onStage({ ...stage, drafts })}
        onContinue={(goals, drafts) => onStage(reviewStage(goals, { ...stage, drafts }, planInput))}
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

/** The first steps, until the spending is worked out: the bank file, its cards and the cards' own files. */
function FileSteps({ stage, budgetId, currency, locale, accountNames, columnDetection, detectStatementColumns, openStatementCards, onStage, onSpending }: {
  stage: Extract<Stage, { step: "bank" | "cards" | "opened" | "cardFiles" }>;
  budgetId: string;
  currency: string;
  locale: string;
  accountNames: string[];
  columnDetection: boolean;
  detectStatementColumns: DetectColumns;
  openStatementCards: (formData: FormData) => Promise<OpenedCards>;
  onStage: (stage: Stage) => void;
  onSpending: (bankRows: StatementRow[], cards: CardForSpending[], cardRows: StatementRow[]) => void;
}) {
  const t = useTranslations("statements");
  const withCards = (drafts: CardDraft[]) => cardsForSpending(drafts, accountNames);
  // With no cards to ask about, the card statements step is skipped.
  const toCardFiles = (bankRows: StatementRow[], cards: Card[]) =>
    cards.length > 0 ? onStage({ step: "cardFiles", bankRows, cards }) : onSpending(bankRows, [], []);

  switch (stage.step) {
    case "bank":
      return (
        <StatementFileReader
          budgetId={budgetId}
          intro={t("upload.intro", { months: ASKED_MONTHS })}
          fileLabel={t("upload.fileLabel")}
          continueLabel={t("mapping.continue")}
          columnDetection={columnDetection}
          detectStatementColumns={detectStatementColumns}
          onRows={(bankRows, _fileName, account) => onStage({ step: "cards", bankRows, account })}
        />
      );
    case "cards":
      return (
        <StatementCardsStep
          budgetId={budgetId}
          rows={stage.bankRows}
          account={stage.account}
          locale={locale}
          currency={currency}
          accountNames={accountNames}
          openStatementCards={openStatementCards}
          onOpened={(result, drafts) => onStage({ step: "opened", bankRows: stage.bankRows, result, cards: withCards(drafts) })}
          onSkip={(drafts) => toCardFiles(stage.bankRows, withCards(drafts))}
          onBack={() => onStage({ step: "bank" })}
        />
      );
    case "opened":
      return <StatementDoneStep result={stage.result} onContinue={() => toCardFiles(stage.bankRows, stage.cards)} />;
    case "cardFiles":
      return (
        <StatementCardFilesStep
          budgetId={budgetId}
          cards={stage.cards}
          columnDetection={columnDetection}
          detectStatementColumns={detectStatementColumns}
          onContinue={(cards, cardRows) => onSpending(stage.bankRows, cards, cardRows)}
        />
      );
  }
}

type StepProps = {
  stage: Stage;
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
  planInput: PlanInput;
  onStage: (stage: Stage) => void;
  onSpending: (bankRows: StatementRow[], cards: CardForSpending[], cardRows: StatementRow[]) => void;
};

/** The step the tool is on. */
function CurrentStep(props: StepProps) {
  const { stage, onStage } = props;
  if (stage.step === "spending") {
    return (
      <StatementSpendingStep
        budgetId={props.budgetId}
        payees={stage.payees}
        months={stage.months}
        initial={stage}
        currency={props.currency}
        aiSorting={props.columnDetection}
        sortStatementPayees={props.sortStatementPayees}
        onChange={(groups, sorted) => onStage({ ...stage, groups, sorted })}
        onContinue={(groups) => onStage({ ...stage, step: "goals", groups })}
      />
    );
  }
  if (stage.step === "goals" || stage.step === "review") return <PlanSteps {...props} stage={stage} />;
  return <FileSteps {...props} stage={stage} />;
}

/**
 * The tool's stage, from the bank statement on, and the analysis saved
 * earlier that the user can pick up (ADR 0032) until they start over or
 * move on.
 */
function useToolStage(savedAnalysis: SavedAnalysis | null, planInput: PlanInput) {
  const [stage, setStage] = useState<Stage>({ step: "bank" });
  const [offer, setOffer] = useState(savedAnalysis);
  const [resumed, setResumed] = useState(false);

  const toSpending = (bankRows: StatementRow[], cards: CardForSpending[], cardRows: StatementRow[]) =>
    setStage({ step: "spending", ...spendingAnalysis(bankRows, cards, cardRows) });
  const startOver = () => {
    setResumed(false);
    setOffer(null);
    setStage({ step: "bank" });
  };
  const resume = () => {
    setStage(resumedStage(offer, planInput));
    setResumed(true);
    setOffer(null);
  };
  return { stage, setStage, offer, resumed, toSpending, startOver, resume };
}

type ToolStage = ReturnType<typeof useToolStage>;

/** The offer to pick up a saved analysis, on the bank statement step, and where saving stands from the spending step on. */
function Notices({ budgetId, locale, tool, savedAt, showSaved, saveStatus, clearStatementAnalysis }: {
  budgetId: string;
  locale: string;
  tool: ToolStage;
  savedAt: string | null;
  showSaved: boolean;
  saveStatus: SaveStatus;
  clearStatementAnalysis: ClearAnalysis;
}) {
  if (tool.offer && tool.stage.step === "bank") {
    return (
      <ResumeOffer
        budgetId={budgetId}
        savedOn={savedAt ? savedOnLabel(savedAt, locale) : ""}
        clearStatementAnalysis={clearStatementAnalysis}
        onResume={tool.resume}
        onCleared={tool.startOver}
      />
    );
  }
  if (!showSaved) return null;
  return (
    <SavedNotice
      budgetId={budgetId}
      resumed={tool.resumed}
      status={saveStatus}
      clearStatementAnalysis={clearStatementAnalysis}
      onCleared={tool.startOver}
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
 * applying sends only the kept names and targets (docs/adr/0031), and from
 * the spending step on the analysis worked out from the files is saved to
 * the Budget, to pick up later on any device (docs/adr/0032).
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
  savedAnalysis,
  savedAt,
  saveStatementAnalysis,
  clearStatementAnalysis,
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
  savedAnalysis: SavedAnalysis | null;
  /** When the saved analysis was last saved, as an ISO date-time. */
  savedAt: string | null;
  saveStatementAnalysis: SaveAnalysis;
  clearStatementAnalysis: ClearAnalysis;
}) {
  const labels = usePlanLabels();
  const planInput: PlanInput = { labels, locale: isLocale(locale) ? locale : DEFAULT_LOCALE };
  const tool = useToolStage(savedAnalysis, planInput);
  const { stage, setStage } = tool;
  const saved = toSaved(stage);
  const saveStatus = useAnalysisSaving(budgetId, saved, savedAnalysis, saveStatementAnalysis);

  const steps = (
    <CurrentStep
      stage={stage}
      budgetId={budgetId}
      currency={currency}
      locale={locale}
      accountNames={accountNames}
      columnDetection={columnDetection}
      detectStatementColumns={detectStatementColumns}
      openStatementCards={openStatementCards}
      sortStatementPayees={sortStatementPayees}
      existingCategories={existingCategories}
      applyStatementPlan={applyStatementPlan}
      planInput={planInput}
      onStage={setStage}
      onSpending={tool.toSpending}
    />
  );

  return (
    <div className="max-w-2xl space-y-300 rounded-lg border border-neutral-200 bg-neutral-0 p-300">
      <StatementSteps current={STEP_STRIP[stage.step]} />
      <Notices
        budgetId={budgetId}
        locale={locale}
        tool={tool}
        savedAt={savedAt}
        showSaved={saved !== null}
        saveStatus={saveStatus}
        clearStatementAnalysis={clearStatementAnalysis}
      />
      {steps}
    </div>
  );
}
